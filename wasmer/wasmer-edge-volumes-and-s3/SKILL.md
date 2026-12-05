---
name: wasmer-edge-volumes-and-s3
description: "Attach persistent disk storage to a Wasmer Edge app and expose it as an S3-compatible object store, using the `wasmer` CLI. Use when an app deployed to Wasmer must keep files across restarts and redeploys, when asked to add a volume, when asked to upload or download files in a Wasmer app's storage, when asked for S3 credentials for a Wasmer volume, or when wiring an app to read/write files at a mount path. Covers the volumes block, the fr-roub1 requirement, S3 enablement, credential retrieval, rclone and boto3 usage, credential rotation, and the data-loss traps of renaming volumes. For the managed SQL database read `wasmer-edge-databases`; to deploy the app read `wasmer-edge-deploy`."
license: MIT
---

# Volumes and S3 object storage on Wasmer Edge

Edge instances are ephemeral: the filesystem is thrown away when an instance stops. A **volume**
is the persistent disk that survives that. Every volume is also an **S3-compatible bucket** once
you turn S3 on for it, which is how you get data in and out from outside the app.

## Declare volumes

```yaml
kind: wasmer.io/App.v0
owner: <you>
name: my-app
package: .
volumes:
  - name: uploads        # unique within the app; this is the volume's identity
    mount: /data         # where it appears in the container filesystem
locality:
  regions:
    - fr-roub1           # the ONLY region that supports volumes
```

Deploy normally and the volume is created and mounted. Read and write it like any directory —
`open("/data/x.txt", "w")`, `fs.writeFile("/data/x.json")`, etc.

Facts that matter:

- **Volumes live only in `fr-roub1`.** Same rule as databases; pin `locality.regions`.
- **Read-write-many.** Multiple instances (and multiple mounts) see the same volume, so it is
  fine for uploads and shared assets but **not** a safe home for a database file.
- **The name is the identity.** Renaming or removing an entry and redeploying **deletes the old
  volume and its data**, unrecoverably. Add new volumes instead of renaming live ones.
- One volume can be mounted at several paths; several volumes can live in one app.

## Expose it as S3

S3 access is opt-in per volume:

```bash
wasmer app volume enable-s3 <app>              # all volumes
wasmer app volume enable-s3 <app> --volume uploads   # just one (name, mount, or id)
wasmer app volume enable-s3 <app> --disable    # turn it back off
```

Then fetch credentials:

```bash
wasmer app volume credentials <app> -f json    # endpoint, access_key, secret_key per volume
wasmer app volume credentials <app>            # rclone config snippet (default format)
wasmer app volume credentials <app> -f yaml | table
```

The JSON entry looks like:

```json
[{ "app_name": "my-app", "volume": "/data",
   "access_key": "s3ak_…", "secret_key": "s3sk_…",
   "endpoint": "https://<id>.s3.wasmer.app" }]
```

Treat those keys as secrets: they grant full read/write to that volume. Do not paste them into
committed files, logs, or the app's own env vars.

## Use it from outside the app

### boto3

Wasmer's S3 endpoint is strict about request checksums. boto3's newer default (always compute a
checksum) fails `PutObject` with `XAmzContentSHA256Mismatch`. Set the checksum modes to
`when_required`:

```python
import json, boto3
from botocore.config import Config

c = json.loads(open("creds.json").read())[0]
cfg = Config(signature_version="s3v4",
             s3={"addressing_style": "path"},
             request_checksum_calculation="when_required",
             response_checksum_validation="when_required")
s3 = boto3.client("s3", endpoint_url=c["endpoint"],
                  aws_access_key_id=c["access_key"],
                  aws_secret_access_key=c["secret_key"],
                  region_name="us-east-1", config=cfg)

bucket = s3.list_buckets()["Buckets"][0]["Name"]   # there is exactly one per volume
s3.put_object(Bucket=bucket, Key="hello.txt", Body=b"hi")
print([o["Key"] for o in s3.list_objects_v2(Bucket=bucket).get("Contents", [])])
```

Key points: `list_buckets` returns **one** bucket; object keys are the paths inside the volume
(`hello.txt` is `/data/hello.txt` in the app). Without the checksum config, writes fail while
reads and listings succeed — a confusing half-broken state.

### rclone

`wasmer app volume credentials <app>` prints a ready-made config snippet. Append it to
`~/.config/rclone/rclone.conf` (path from `rclone config file`), then:

```bash
rclone lsd  edge-<app>-data:              # volumes
rclone copy ./index.html edge-<app>-data:uploads/   # upload into the volume
rclone mount edge-<app>-data:uploads ./mnt          # mount locally
```

The target name is whatever the printed section header says (e.g. `[edge-my-app-data]`).

## Operate it

```bash
wasmer app volume list <app>          # name, mount path, used size, S3 enabled/disabled
wasmer app volume rotate-secrets <app>            # rotate S3 keys for all volumes
wasmer app volume rotate-secrets <app> --volume uploads
wasmer app volume enable-s3 <app> --disable
```

Rotating prints the new credentials; update anything outside the platform that holds them.
The dashboard's **Storage** tab also has a file explorer ("Explore files") for browsing a
volume without any client. Volume data is backed up daily (24h RPO); restores go through Wasmer
support.

## Verify persistence, not just existence

A volume that exists is not a volume that persists. Prove it with a counter, then force a new
instance by redeploying:

```python
@app.route("/")
def index():
    p = "/data/counter.txt"
    n = int(open(p).read()) if os.path.exists(p) else 0
    open(p, "w").write(str(n + 1))
    return json.dumps({"hits": n + 1, "files": sorted(os.listdir("/data"))})
```

Call it twice (values increment), `wasmer deploy` again, call it again (it keeps counting from
where it was). Then write a file through S3 and confirm the app lists it.

## References

- [references/s3-clients.md](references/s3-clients.md) — full boto3 / rclone / curl recipes, the
  checksum workaround in context, and the error table.
