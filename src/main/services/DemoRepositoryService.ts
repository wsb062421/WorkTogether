import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import type { DemoAction, Project } from "@shared/contracts";

interface ProcessResult {
  code: number;
  stdout: string;
  stderr: string;
}

interface TaskRecipe {
  file: string;
  testFile: string;
  content: string;
}

const solutionByAction: Record<DemoAction, TaskRecipe> = {
  inventory_summary: {
    file: "app/inventory.py",
    testFile: "tests/test_inventory.py",
    content: `def summarize_inventory(items):
    summary = {}
    for item in items:
        sku = item["sku"]
        summary[sku] = summary.get(sku, 0) + item["quantity"]
    return summary
`
  },
  discount_rule: {
    file: "app/pricing.py",
    testFile: "tests/test_pricing.py",
    content: `def payable_amount(items, discount_threshold=100, discount_rate=0.1):
    subtotal = sum(item["price"] * item["quantity"] for item in items)
    if subtotal >= discount_threshold:
        return round(subtotal * (1 - discount_rate), 2)
    return round(subtotal, 2)
`
  },
  stock_validation: {
    file: "app/orders.py",
    testFile: "tests/test_orders.py",
    content: `class StockError(ValueError):
    pass


def create_order(sku, quantity, available):
    if quantity <= 0:
        raise ValueError("购买数量必须大于零")
    if quantity > available:
        raise StockError(f"库存不足：可用 {available}，请求 {quantity}")
    return {
        "sku": sku,
        "quantity": quantity,
        "status": "pending_delivery",
    }
`
  }
};

export class DemoRepositoryService {
  private pythonCommand: { command: string; prefixArgs: string[] } | null =
    null;

  constructor(
    private readonly workspaceRoot: string,
    private readonly templatePath: string,
    private readonly pythonRoot = process.cwd()
  ) {}

  private workspacePath(project: Project): string {
    const target = resolve(this.workspaceRoot, project.workspaceDirectory);
    const root = resolve(this.workspaceRoot);
    const pathFromRoot = relative(root, target);
    if (
      isAbsolute(pathFromRoot) ||
      pathFromRoot === ".." ||
      pathFromRoot.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)
    ) {
      throw new Error("项目工作区路径超出允许范围");
    }
    return target;
  }

  async ensureWorkspace(project: Project): Promise<void> {
    const workspacePath = this.workspacePath(project);
    const requiredFiles = [
      "app/inventory.py",
      "app/pricing.py",
      "app/orders.py",
      "tests/test_inventory.py",
      "tests/test_pricing.py",
      "tests/test_orders.py"
    ];

    const filesArePresent =
      project.source !== "demo" ||
      requiredFiles.every((file) =>
        existsSync(join(workspacePath, file))
      );
    const gitCheck = filesArePresent
      ? await this.runCommand(
          "git",
          ["rev-parse", "--is-inside-work-tree"],
          workspacePath
        )
      : null;
    const workspaceIsUsable =
      filesArePresent &&
      gitCheck?.code === 0 &&
      gitCheck.stdout.trim() === "true";
    if (!workspaceIsUsable) {
      await this.resetWorkspace(project);
    }
  }

  async resetWorkspace(project: Project): Promise<void> {
    const workspacePath = this.workspacePath(project);
    if (existsSync(workspacePath)) {
      await this.removePathWithRetry(workspacePath);
    }
    mkdirSync(dirname(workspacePath), { recursive: true });

    if (project.source === "clone") {
      if (!project.repositoryUrl) {
        throw new Error("克隆项目缺少仓库地址");
      }
      const clone = await this.runCommand(
        "git",
        ["clone", "--depth", "1", "--", project.repositoryUrl, workspacePath],
        dirname(workspacePath),
        60_000
      );
      if (clone.code !== 0) {
        throw new Error(`克隆项目失败：${clone.stderr}`);
      }
    } else if (project.source === "demo") {
      cpSync(this.templatePath, workspacePath, { recursive: true });
    } else {
      mkdirSync(workspacePath, { recursive: true });
      writeFileSync(
        join(workspacePath, "README.md"),
        `# ${project.name}\n\n项目由 WorkTogether 创建。\n`,
        "utf8"
      );
    }

    const init = await this.runCommand(
      "git",
      ["init", "-b", "main"],
      workspacePath
    );
    const alreadyGitRepository =
      init.stderr.includes("Reinitialized existing Git repository");
    if (init.code !== 0 && !alreadyGitRepository) {
      throw new Error(`初始化演示仓库失败：${init.stderr}`);
    }
    await this.commitAll(workspacePath, `初始化项目：${project.name}`);

    const verification = await this.runGit(workspacePath, [
      "rev-parse",
      "--verify",
      "HEAD"
    ]);
    if (!verification.stdout.trim()) {
      throw new Error("演示仓库初始化后缺少有效提交");
    }
  }

  async deleteWorkspace(project: Project): Promise<void> {
    const workspacePath = this.workspacePath(project);
    if (existsSync(workspacePath)) {
      await this.removePathWithRetry(workspacePath);
    }
  }

  async executeTask(
    project: Project,
    taskId: string,
    action: DemoAction
  ): Promise<{
    diff: string;
    commit: string;
    filePath: string;
    command: string;
    exitCode: number;
    passed: boolean;
    durationMs: number;
    stdout: string;
    stderr: string;
  }> {
    await this.ensureWorkspace(project);
    const workspacePath = this.workspacePath(project);
    const recipe = solutionByAction[action];
    const testPath = join(workspacePath, recipe.testFile);
    if (!existsSync(testPath)) {
      throw new Error(
        `当前项目缺少任务测试文件 ${recipe.testFile}，该协作演示任务不能用于这个项目`
      );
    }
    const targetPath = join(workspacePath, recipe.file);
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, recipe.content, "utf8");

    const diffResult = await this.runGit(workspacePath, [
      "diff",
      "--",
      recipe.file
    ]);
    const python = this.resolvePython();
    const command = python
      ? `${python.display} -m pytest -q ${recipe.testFile}`
      : `python -m pytest -q ${recipe.testFile}`;
    const startedAt = Date.now();
    let test: ProcessResult;
    if (python) {
      test = await this.runCommand(
        python.command,
        [...python.prefixArgs, "-m", "pytest", "-q", recipe.testFile],
        workspacePath,
        45_000
      );
    } else {
      test = {
          code: 127,
          stdout: "",
          stderr:
            "未找到可用的 Python。请在 .env.local 中设置 PYTHON_BIN，或创建项目 .venv。"
      };
    }
    const durationMs = Date.now() - startedAt;

    let commit = "";
    if (test.code === 0) {
      await this.commitAll(
        workspacePath,
        `完成任务 ${taskId}：${recipe.file}`
      );
      const rev = await this.runGit(workspacePath, ["rev-parse", "HEAD"]);
      commit = rev.stdout.trim();
    }

    return {
      diff:
        diffResult.stdout ||
        `已写入 ${recipe.file}。若 diff 为空，说明该文件已由当前任务修复。`,
      commit,
      filePath: recipe.file,
      command,
      exitCode: test.code,
      passed: test.code === 0,
      durationMs,
      stdout: test.stdout,
      stderr: test.stderr
    };
  }

  readFile(project: Project, filePath: string): string {
    return readFileSync(join(this.workspacePath(project), filePath), "utf8");
  }

  private async commitAll(
    workspacePath: string,
    message: string
  ): Promise<ProcessResult> {
    await this.runGit(workspacePath, ["add", "."]);
    return this.runGit(
      workspacePath,
      [
        "commit",
        "-m",
        message
      ],
      true
    );
  }

  private runGit(
    workspacePath: string,
    args: string[],
    allowEmptyFailure = false
  ): Promise<ProcessResult> {
    return this.runCommand(
      "git",
      [
        "-c",
        "user.name=团队协作智能体",
        "-c",
        "user.email=demo@local",
        ...args
      ],
      workspacePath
    ).then((result) => {
      if (result.code !== 0 && !allowEmptyFailure) {
        throw new Error(result.stderr || `git ${args.join(" ")} 失败`);
      }
      return result;
    });
  }

  private async removePathWithRetry(path: string): Promise<void> {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      try {
        rmSync(path, { recursive: true, force: true });
        return;
      } catch (error) {
        if (attempt === 4) {
          throw error;
        }
        await new Promise((resolvePromise) =>
          setTimeout(resolvePromise, attempt * 250)
        );
      }
    }
  }

  private resolvePython():
    | { command: string; prefixArgs: string[]; display: string }
    | null {
    if (this.pythonCommand) {
      return {
        ...this.pythonCommand,
        display: this.pythonCommand.command
      };
    }

    const candidates: Array<{
      command: string;
      prefixArgs: string[];
    }> = [
      ...(process.env.PYTHON_BIN
        ? [
            {
              command: process.env.PYTHON_BIN,
              prefixArgs: [] as string[]
            }
          ]
        : []),
      {
        command: join(this.pythonRoot, ".venv", "Scripts", "python.exe"),
        prefixArgs: []
      },
      { command: "python", prefixArgs: [] },
      { command: "py", prefixArgs: ["-3"] }
    ];

    for (const candidate of candidates) {
      const result = spawnSync(
        candidate.command,
        [...candidate.prefixArgs, "-c", "import pytest"],
        {
          windowsHide: true,
          encoding: "utf8",
          timeout: 10_000
        }
      );
      if (!result.error && result.status === 0) {
        this.pythonCommand = candidate;
        return {
          ...candidate,
          display: `${candidate.command} ${candidate.prefixArgs.join(" ")}`.trim()
        };
      }
    }
    return null;
  }

  private runCommand(
    command: string,
    args: string[],
    cwd: string,
    timeoutMs = 15_000
  ): Promise<ProcessResult> {
    return new Promise((resolve) => {
      const child = spawn(command, args, {
        cwd,
        windowsHide: true,
        shell: false,
        env: {
          ...process.env,
          PYTHONIOENCODING: "utf-8"
        }
      });
      let stdout = "";
      let stderr = "";
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          child.kill();
          settled = true;
          resolve({
            code: 124,
            stdout,
            stderr: `${stderr}\n命令执行超时`
          });
        }
      }, timeoutMs);

      child.stdout.setEncoding("utf8");
      child.stderr.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        stdout += chunk;
      });
      child.stderr.on("data", (chunk: string) => {
        stderr += chunk;
      });
      child.on("error", (error) => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          resolve({ code: 127, stdout, stderr: String(error) });
        }
      });
      child.on("close", (code) => {
        if (!settled) {
          clearTimeout(timer);
          settled = true;
          resolve({ code: code ?? 1, stdout, stderr });
        }
      });
    });
  }
}
