import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ProjectNameTakenError,
  ProjectNotFoundError,
} from "../../../src/modules/projects/errors";
import {
  createProjectService,
  type ProjectService,
} from "../../../src/modules/projects/service";
import { asProjectId, type ProjectCursor } from "../../../src/modules/projects/types";
import { silentLogger, type Logger } from "../../../src/shared/logger";
import { buildNewProject } from "../../factories/project";
import {
  createInMemoryProjectRepository,
  type InMemoryProjectRepository,
} from "../../fixtures/in-memory-project-repository";

const MISSING_ID = asProjectId("00000000-0000-4000-8000-000000000000");

describe("ProjectService", () => {
  let clock: number;
  let repository: InMemoryProjectRepository;
  let service: ProjectService;
  let logger: Logger;
  let info: ReturnType<typeof vi.fn<Logger["info"]>>;

  beforeEach(() => {
    clock = Date.parse("2026-03-01T12:00:00.000Z");
    const now = (): Date => new Date(clock);
    info = vi.fn<Logger["info"]>();
    logger = { ...silentLogger, info };
    repository = createInMemoryProjectRepository(now);
    service = createProjectService({ repository, logger, now });
  });

  const tick = (milliseconds = 1_000): void => {
    clock += milliseconds;
  };

  describe("create", () => {
    it("stores the project and logs its id, not its contents", async () => {
      const project = await service.create(
        buildNewProject({ name: "Atlas", description: "x" }),
      );

      expect(project).toMatchObject({ name: "Atlas", description: "x" });
      expect(repository.all()).toHaveLength(1);
      expect(info).toHaveBeenCalledWith({ projectId: project.id }, "project created");
    });

    it("rejects a duplicate name", async () => {
      await service.create(buildNewProject({ name: "Atlas" }));
      await expect(
        service.create(buildNewProject({ name: "Atlas" })),
      ).rejects.toBeInstanceOf(ProjectNameTakenError);
    });
  });

  describe("get", () => {
    it("returns an existing project", async () => {
      const created = await service.create(buildNewProject());
      await expect(service.get(created.id)).resolves.toEqual(created);
    });

    it("throws not-found for an unknown id", async () => {
      await expect(service.get(MISSING_ID)).rejects.toBeInstanceOf(ProjectNotFoundError);
    });
  });

  describe("update", () => {
    it("changes only the supplied fields and stamps updatedAt from the clock", async () => {
      const created = await service.create(
        buildNewProject({ name: "Atlas", description: "old" }),
      );
      tick();

      const updated = await service.update(created.id, { description: "new" });

      expect(updated.name).toBe("Atlas");
      expect(updated.description).toBe("new");
      expect(updated.createdAt).toEqual(created.createdAt);
      expect(updated.updatedAt.getTime()).toBe(clock);
    });

    it("can clear the description with null", async () => {
      const created = await service.create(buildNewProject({ description: "something" }));
      await expect(
        service.update(created.id, { description: null }),
      ).resolves.toMatchObject({
        description: null,
      });
    });

    it("lets a project keep its own name", async () => {
      const created = await service.create(buildNewProject({ name: "Atlas" }));
      await expect(service.update(created.id, { name: "Atlas" })).resolves.toMatchObject({
        name: "Atlas",
      });
    });

    it("rejects renaming onto another project's name", async () => {
      await service.create(buildNewProject({ name: "Atlas" }));
      const other = await service.create(buildNewProject({ name: "Borealis" }));
      await expect(service.update(other.id, { name: "Atlas" })).rejects.toBeInstanceOf(
        ProjectNameTakenError,
      );
    });

    it("throws not-found for an unknown id", async () => {
      await expect(service.update(MISSING_ID, { name: "x" })).rejects.toBeInstanceOf(
        ProjectNotFoundError,
      );
    });
  });

  describe("remove", () => {
    it("deletes the project", async () => {
      const created = await service.create(buildNewProject());
      await service.remove(created.id);
      await expect(service.get(created.id)).rejects.toBeInstanceOf(ProjectNotFoundError);
    });

    it("throws not-found when nothing was deleted", async () => {
      await expect(service.remove(MISSING_ID)).rejects.toBeInstanceOf(
        ProjectNotFoundError,
      );
    });
  });

  describe("list", () => {
    async function seed(count: number): Promise<void> {
      for (let index = 0; index < count; index += 1) {
        await service.create(buildNewProject({ name: `Project ${String(index)}` }));
        tick();
      }
    }

    it("returns an empty page with no cursor for an empty store", async () => {
      await expect(service.list({ limit: 5 })).resolves.toEqual({
        items: [],
        next: null,
      });
    });

    it("returns everything and no cursor when the data fits on one page", async () => {
      await seed(3);
      const page = await service.list({ limit: 3 });
      expect(page.items).toHaveLength(3);
      expect(page.next).toBeNull();
    });

    it("orders newest first and walks pages without gaps or repeats", async () => {
      await seed(5);

      const first = await service.list({ limit: 2 });
      expect(first.items.map((p) => p.name)).toEqual(["Project 4", "Project 3"]);
      expect(first.next).not.toBeNull();

      const second = await service.list({ limit: 2, after: first.next! });
      expect(second.items.map((p) => p.name)).toEqual(["Project 2", "Project 1"]);

      const third = await service.list({ limit: 2, after: second.next! });
      expect(third.items.map((p) => p.name)).toEqual(["Project 0"]);
      expect(third.next).toBeNull();
    });

    it("keeps pagination stable when rows share a timestamp", async () => {
      for (let index = 0; index < 4; index += 1) {
        await service.create(buildNewProject({ name: `Tied ${String(index)}` }));
      }

      const seen: string[] = [];
      let after: ProjectCursor | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await service.list(
          after === undefined ? { limit: 1 } : { limit: 1, after },
        );
        seen.push(...page.items.map((project) => project.name));
        if (page.next === null) {
          break;
        }
        after = page.next;
      }

      expect([...seen].sort()).toEqual(["Tied 0", "Tied 1", "Tied 2", "Tied 3"]);
      expect(new Set(seen).size).toBe(4);
    });
  });
});
