/**
 * [INPUT]: Project paths, validated file upload metadata, and the file contents.
 * [OUTPUT]: Content-addressed attachments and safe file resolution for the HTTP route.
 * [POS]: AppRegistry checks project scope before accessing these files.
 * [PROTOCOL]: Update this header when making changes.
 */

// @effect-diagnostics nodeBuiltinImport:off -- Uploads use an atomic file link and a native content hash.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import { APP_FILE_LIMIT, appFileUrl, type AppFilePutInput } from "@t3tools/contracts";
import { appDirectory, appError, appFile } from "./AppPaths.ts";

export async function putAttachment(
  root: string,
  { projectId, name, bytes }: typeof AppFilePutInput.Type,
) {
  const data = Buffer.from(bytes, "base64");
  if (data.length > APP_FILE_LIMIT) throw appError("The file exceeds 25 MB.", "too_large");
  if (data.toString("base64") !== bytes) throw appError("The file contents must be Base64.");
  const suffix = /\.([a-z0-9]{1,12})$/i.exec(name)?.[1]?.toLowerCase() ?? "bin";
  const id = NodeCrypto.createHash("sha256").update(data).digest("hex") + "." + suffix;
  const directory = (await appDirectory(root, [".bottega", "files"], true))!;
  const filename = NodePath.join(directory, id);
  if (!(await appFile(directory, id))) {
    const temporary = NodePath.join(directory, `.upload-${NodeCrypto.randomUUID()}`);
    try {
      await NodeFSP.writeFile(temporary, data, { flag: "wx", mode: 0o600 });
      try {
        await NodeFSP.link(temporary, filename);
      } catch (cause) {
        if (
          !(
            cause instanceof Error &&
            "code" in cause &&
            cause.code === "EEXIST" &&
            (await appFile(directory, id))
          )
        )
          throw cause;
      }
    } finally {
      await NodeFSP.rm(temporary, { force: true });
    }
  }
  return { id, url: appFileUrl(projectId, id) };
}

export async function readAttachment(root: string, id: string) {
  const directory = await appDirectory(root, [".bottega", "files"]);
  return directory === undefined ? undefined : appFile(directory, id);
}
