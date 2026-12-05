# Using a Wasmer volume as S3

## Bootstrap

```bash
wasmer app volume enable-s3 <app>
wasmer app volume credentials <app> -f json > creds.json
python3 -c "import json; c=json.load(open('creds.json'))[0]; print(c['endpoint'], c['volume'])"
```

There is exactly **one bucket** per volume. Object keys map to paths under the mount point.
`put_object(Key="a/b.txt")` shows up as `/data/a/b.txt` inside the app.

## boto3 (note the checksum config)

```python
import boto3
from botocore.config import Config

cfg = Config(
    signature_version="s3v4",
    s3={"addressing_style": "path"},
    request_checksum_calculation="when_required",
    response_checksum_validation="when_required",
)
s3 = boto3.client(
    "s3",
    endpoint_url=c["endpoint"],
    aws_access_key_id=c["access_key"],
    aws_secret_access_key=c["secret_key"],
    region_name="us-east-1",
    config=cfg,
)
bucket = s3.list_buckets()["Buckets"][0]["Name"]

s3.put_object(Bucket=bucket, Key="uploads/report.pdf", Body=open("report.pdf", "rb"))
s3.download_file(bucket, "uploads/report.pdf", "report.downloaded.pdf")
for o in s3.list_objects_v2(Bucket=bucket, Prefix="uploads/").get("Contents", []):
    print(o["Key"], o["Size"])
s3.delete_object(Bucket=bucket, Key="uploads/report.pdf")
```

If you see `XAmzContentSHA256Mismatch` on write, the two `*_checksum_*` settings are missing.

## rclone

```bash
wasmer app volume credentials <app>             # prints:
# [edge-my-app-data]
# type = s3
# provider = Other
# acl = private
# access_key_id = s3ak_…
# secret_access_key = s3sk_…
# endpoint = https://<id>.s3.wasmer.app

rclone config file                              # where that file lives
# append the section, then:
rclone lsd  edge-my-app-data:
rclone copy ./local.txt edge-my-app-data:uploads/
rclone sync edge-my-app-data:uploads ./backup
rclone mount edge-my-app-data:uploads ./mnt      # requires FUSE
```

## Plain curl (SigV4 is painful — prefer a client)

If you must script it without a client, set the checksum header explicitly:

```bash
curl -X PUT "https://<id>.s3.wasmer.app/<bucket>/hello.txt" \
  -H "x-amz-content-sha256: UNSIGNED-PAYLOAD" \
  --aws-sigv4 "aws:amz:us-east-1:s3" \
  --user "$ACCESS_KEY:$SECRET_KEY" \
  --data-binary @hello.txt
```

Or drop the `--aws-sigv4` and use boto3/rclone. This is why a client is recommended.

## Error → cause

| Error | Cause |
| - | - |
| `XAmzContentSHA256Mismatch` on PUT | boto3 default checksum; set `request_checksum_calculation="when_required"` |
| `AWS Access Key Id ... does not exist` | Rotated — rerun `wasmer app volume credentials` |
| `Access Denied` | Used the wrong volume's key (each volume has its own) |
| Empty listing but files exist in the app | Files written before the volume was attached, or to a path outside the mount |
| Files gone after a redeploy | Volume was renamed or removed in `app.yaml` — data is deleted |
| S3 endpoint 404 | S3 is per-volume and opt-in; run `wasmer app volume enable-s3` |

## Checklist before declaring storage done

1. `wasmer app volume list <app>` shows the volume, correct mount, `S3 enabled`.
2. The app writes to the mount path and the value survives a redeploy.
3. An S3 client can list, upload, download, and delete, and the app sees the uploaded object.
