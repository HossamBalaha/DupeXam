import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dereferenceDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = fs.lstatSync(fullPath);

    if (stat.isSymbolicLink()) {
      // A DANGLING link (an interrupted bun build leaves some) threw ENOENT from realpathSync and killed the whole desktop:build chain before electron-builder ever ran — remove it and continue (a link whose target never existed dereferences to nothing).
      let target = null;
      try {
        target = fs.realpathSync(fullPath);
      } catch {
        fs.unlinkSync(fullPath);
        continue;
      }
      fs.unlinkSync(fullPath);
      fs.cpSync(target, fullPath, {recursive: true, dereference: true});
    } else if (stat.isDirectory()) {
      dereferenceDir(fullPath);
    }
  }
}

dereferenceDir(path.join(__dirname, "..", ".next", "standalone"));
console.log("Dereferenced standalone symlinks successfully.");
