import {
  copyFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { spawnSync } from "node:child_process";
import { basename, dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Project } from "@shared/contracts";
import { DemoRepositoryService } from "../src/main/services/DemoRepositoryService";
import { pythonExecutable } from "./helpers/python";

const temporaryDirectories: string[] = [];

function createWorkspace(): {
  workspace: string;
  project: Project;
  service: DemoRepositoryService;
} {
  const workspace = mkdtempSync(join(process.cwd(), ".tmp-day3-repo-"));
  temporaryDirectories.push(workspace);
  const now = new Date().toISOString();
  const project: Project = {
    id: `project-${basename(workspace)}`,
    name: "测试项目",
    repositoryName: "test/project",
    repositoryUrl: null,
    workspaceDirectory: basename(workspace),
    source: "demo",
    planVersion: 0,
    createdAt: now,
    updatedAt: now
  };
  return {
    workspace,
    project,
    service: new DemoRepositoryService(
      dirname(workspace),
      join(process.cwd(), "demo-template"),
      process.cwd()
    )
  };
}

function runTests(workspace: string, testFile: string) {
  return spawnSync(
    pythonExecutable(),
    ["-m", "pytest", "-q", testFile],
    {
      cwd: workspace,
      encoding: "utf8",
      windowsHide: true
    }
  );
}

afterEach(() => {
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop();
    if (directory) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});

describe("DemoRepositoryService", () => {
  it(
    "repairs a workspace whose Git metadata is incomplete",
    async () => {
      const { workspace, project, service } = createWorkspace();
      await service.resetWorkspace(project);

      rmSync(join(workspace, ".git", "HEAD"), { force: true });
      await service.ensureWorkspace(project);

      const git = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
        cwd: workspace,
        encoding: "utf8",
        windowsHide: true
      });
      expect(git.status).toBe(0);
      expect(git.stdout.trim()).toBe("true");
    },
    15_000
  );

  it("runs a real failing baseline, applies code, runs pytest and commits", async () => {
    const { workspace, project, service } = createWorkspace();
    await service.resetWorkspace(project);

    const baseline = runTests(workspace, "tests/test_inventory.py");
    expect(baseline.status).not.toBe(0);

    const result = await service.executeTask(
      project,
      "task-inventory",
      "inventory_summary"
    );

    expect(result.passed).toBe(true);
    expect(result.exitCode).toBe(0);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.command).toContain("-m pytest");
    expect(result.diff).toContain("summary.get");
    expect(result.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(service.readFile(project, "app/inventory.py")).toContain(
      'summary[sku] = summary.get(sku, 0) + item["quantity"]'
    );

    const head = spawnSync("git", ["rev-parse", "HEAD"], {
      cwd: workspace,
      encoding: "utf8",
      windowsHide: true
    });
    expect(head.stdout.trim()).toBe(result.commit);
  });

  it("keeps failure evidence and allows a clean retry", async () => {
    const { workspace, project, service } = createWorkspace();
    await service.resetWorkspace(project);

    writeFileSync(
      join(workspace, "tests", "test_inventory.py"),
      `from app.inventory import summarize_inventory\n\n` +
        `def test_duplicate_sku_quantities_are_summed():\n` +
        `    items = [{"sku": "A-1", "quantity": 2}, {"sku": "A-1", "quantity": 3}]\n` +
        `    assert summarize_inventory(items) == {"A-1": 999}\n`,
      "utf8"
    );

    const failed = await service.executeTask(
      project,
      "task-inventory-failed",
      "inventory_summary"
    );
    expect(failed.passed).toBe(false);
    expect(failed.exitCode).not.toBe(0);
    expect(failed.commit).toBe("");
    expect(`${failed.stdout}\n${failed.stderr}`).toContain("failed");

    copyFileSync(
      join(process.cwd(), "demo-template", "tests", "test_inventory.py"),
      join(workspace, "tests", "test_inventory.py")
    );
    const retried = await service.executeTask(
      project,
      "task-inventory-retry",
      "inventory_summary"
    );
    expect(retried.passed).toBe(true);
    expect(retried.commit).toMatch(/^[0-9a-f]{40}$/);
  });
});
