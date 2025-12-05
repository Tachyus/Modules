import { spawn } from "child_process";
import { createWriteStream, promises as fs } from "fs";
import path from "path";
import archiver from "archiver";

const install = process.argv.includes("--install");
const installPy = process.argv.includes("--py");

function run(cmd: string, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    let output = "";
    const proc = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    proc.stdout.on("data", (data) => (output += data.toString()));
    proc.stderr.on("data", (data) => console.error(data.toString()));
    proc.on("close", (code) => {
      if (code === 0) resolve(output);
      else
        reject(new Error(`${cmd} ${args.join(" ")} exited with code ${code}`));
    });
  });
}

//------------------------------------------------------ Fission Init

if (install) {
  try {
    console.log("Delete old namespace");
    await run("kubectl", ["delete", "namespace", "fission"]);
  } catch {}

  try {
    console.log("Starting Namespace!...");
    await run("kubectl", [
      "create",
      "-k",
      "github.com/fission/fission/crds/v1?ref=v1.21.0",
    ]);
    console.log("Installed!...");
  } catch (err) {}

  try {
    console.log("Setting Configuration!...");
    await run("kubectl", ["create", "namespace", "fission"]);
  } catch (err) {}

  try {
    console.log("Installing Fission!...");
    await run("kubectl", [
      "config",
      "set-context",
      "--current",
      "--namespace=fission",
    ]);
    await run("kubectl", [
      "apply",
      "-f",
      "https://github.com/fission/fission/releases/download/v1.21.0/fission-all-v1.21.0.yaml",
    ]);
    await run("kubectl", [
      "config",
      "set-context",
      "--current",
      "--namespace=default",
    ]);
  } catch (err) {}

  console.log("Done Install!...");
}

//------------------------------------------------------ Py Init
else if (installPy) {
  console.log("Install Python...");
  await run("fission", [
    "environment",
    "create",
    "-n",
    "default",
    "--name",
    "python",
    "--image",
    "ghcr.io/fission/python-env",
  ]);
} else {
  //------------------------------------------------------ Register Fission Function
  async function getHash(id: string) {
    const data = new TextEncoder().encode(id);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(""); // 8 bytes = 16 chars
    return `${hashHex}`;
  }

  async function getName(service: string, file: string, content: string) {
    const hash = await getHash(service + file + content);
    return `function-${hash}`;
  }

  const getPath = (name: string = "") => {
    return `/api/${encodeURIComponent(name)}`.toLowerCase();
  };

  const ENV_FISSION = "python39";
  const PKG_FISSION = "main-pkg";
  const METHODS = ["get.py", "post.py", "put.py", "delete.py", "options.py"];
  const ROOT = path.join("./", "Server");

  // Preparate image
  await run("docker", [
    "build",
    "-t",
    "custom/python-gis-fission:latest",
    "./Fission/",
  ]);

  await run("docker", [
    "build",
    "-t",
    "builder/python-gis-fission:latest",
    "./Fission/Builder",
  ]);

  const output = createWriteStream(`${PKG_FISSION}.zip`);
  const archive = archiver("zip", { zlib: { level: 9 } });
  archive.pipe(output);

  async function walk(currentDir: string, baseDir: string = "") {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      const relPath = baseDir ? path.join(baseDir, entry.name) : entry.name;
      if (entry.isDirectory()) {
        archive.append(null as any, {
          name: relPath + "/",
          mode: 0o755,
        });

        await walk(fullPath, relPath);
      } else {
        archive.file(fullPath, {
          name: relPath,
          mode: 0o755,
        });
      }
    }
  }

  await walk(ROOT);
  archive.finalize();

  // Get all registered funcion in fission and delete it
  const outputFunctions: string = await run("fission", ["function", "list"]);
  const currentFunctions = outputFunctions
    .split("\n")
    .slice(1)
    .map((line) => line.split(/\s+/)[0])
    .filter(Boolean);

  for (const current of currentFunctions) {
    await run("fission", ["route", "delete", "--name", current]);
    await run("fission", ["function", "delete", "--name", current]);
  }

  // Try to delete old env
  try {
    await run("fission", ["env", "delete", "--name", ENV_FISSION]);
  } catch {}

  // Create builder env
  await run("fission", [
    "env",
    "create",
    "--name",
    ENV_FISSION,
    "--image",
    "custom/python-gis-fission",
    "--builder",
    "builder/python-gis-fission:latest",
  ]);

  // Try to delete old package
  try {
    await run("fission", ["package", "delete", "--name", PKG_FISSION]);
  } catch {}

  // Create package
  await run("fission", [
    "package",
    "create",
    "--sourcearchive",
    `${PKG_FISSION}.zip`,
    "--name",
    PKG_FISSION,
    "--env",
    ENV_FISSION,
    "--buildcmd",
    "./build.sh",
  ]);

  //Wait package finish
  const start = Date.now();
  while (true) {
    const info = await run("fission", [
      "package",
      "info",
      "--name",
      PKG_FISSION,
    ]);
    if (/Status:\s*succeeded/i.test(info)) {
      console.log(`Package ${PKG_FISSION} is ready!`);
      break;
    }
    if (/Status:\s*failed/i.test(info)) {
      throw new Error(`Package ${PKG_FISSION} failed to build.`);
    }

    console.log("Waiting for package build to finish...");
    console.log(info);
    await new Promise((r) => setTimeout(r, 50000));
  }

  // Get all folders in the "Server" folder
  const entries = await fs.readdir(ROOT, { withFileTypes: true });
  const folders = entries
    .filter((ent) => ent.isDirectory())
    .map((ent) => ent.name);

  // Read files in folder
  for (const folder of folders) {
    // Get "Server" files for each folder
    const endpointPath = path.join(ROOT, folder);
    const endpointEntries = await fs.readdir(endpointPath, {
      withFileTypes: true,
    });
    const files = endpointEntries
      .filter((ent) => ent.isFile())
      .map((ent) => ent.name);

    // Try to read pre-defined config if not exist generate the data
    let config: Record<string, any> = {};
    try {
      const configPath = path.join(endpointPath, "config.json");
      const configRaw = await fs.readFile(configPath, "utf8");
      config = JSON.parse(configRaw);
    } catch {}
    const endpointUrl = config.path ?? getPath(folder);

    // Read any file and register the methods
    for (const file of files) {
      // Only method are available as url
      if (!METHODS.includes(file)) continue;

      const [name] = file.split(".");
      const method = name.toUpperCase()
      const functionPath = path.join(endpointPath, file);
      const functionContent = await fs.readFile(functionPath, "utf8");
      const functionName = await getName(folder, name, functionContent);

      await run("fission", [
        "function",
        "create",
        "--name",
        functionName,
        "--pkg",
        PKG_FISSION,
        "--env",
        ENV_FISSION,
        "--entrypoint",
        `${folder}.${name}.main`,
      ]);

      await run("fission", [
        "route",
        "create",
        "--name",
        functionName,
        "--method",
        method,
        "--url",
        endpointUrl,
        "--function",
        functionName,
      ]);
    }
  }
}
