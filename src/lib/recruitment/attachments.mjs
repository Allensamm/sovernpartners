import { createHash } from "node:crypto";
import { attachmentTypes } from "./attachment-types.mjs";

// Inspect ZIP directory names without expanding Office documents.
function hasOfficePart(bytes, part) {
  const end = bytes.lastIndexOf(Buffer.from("504b0506", "hex"));
  if (
    end < 0 ||
    end + 22 > bytes.length ||
    !bytes.subarray(0, 4).equals(Buffer.from("504b0304", "hex"))
  )
    return false;
  let pos = bytes.readUInt32LE(end + 16);
  const names = new Set();
  while (pos + 46 <= end && bytes.readUInt32LE(pos) === 0x02014b50) {
    const length = bytes.readUInt16LE(pos + 28);
    names.add(bytes.toString("utf8", pos + 46, pos + 46 + length));
    pos +=
      46 + length + bytes.readUInt16LE(pos + 30) + bytes.readUInt16LE(pos + 32);
  }
  return names.has("[Content_Types].xml") && names.has(part);
}
function matchesFormat(ext, bytes) {
  switch (ext) {
    case "pdf":
      return bytes.subarray(0, 5).toString() === "%PDF-";
    case "jpg":
    case "jpeg":
      return bytes.subarray(0, 3).toString("hex") === "ffd8ff";
    case "png":
      return bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
    case "gif":
      return ["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString());
    case "webp":
      return (
        bytes.subarray(0, 4).toString() === "RIFF" &&
        bytes.subarray(8, 12).toString() === "WEBP"
      );
    case "docx":
      return hasOfficePart(bytes, "word/document.xml");
    case "xlsx":
      return hasOfficePart(bytes, "xl/workbook.xml");
    case "pptx":
      return hasOfficePart(bytes, "ppt/presentation.xml");
    case "csv":
    case "txt": {
      if (bytes.includes(0)) return false;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return true;
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}
export async function readAttachment(file) {
  const base = file.name.split(/[\\/]/).pop();
  const dot = base.lastIndexOf(".");
  const ext = base.slice(dot + 1).toLowerCase();
  if (dot < 1 || !Object.hasOwn(attachmentTypes, ext)) return null;
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!matchesFormat(ext, bytes)) return null;
  const filename =
    base
      .slice(0, dot)
      .replace(/[^\p{L}\p{N} ._()-]/gu, "_")
      .slice(0, 165) +
    "." +
    ext;
  return {
    filename,
    content: bytes,
    media_type: attachmentTypes[ext],
    checksum: createHash("sha256").update(bytes).digest("hex"),
  };
}
