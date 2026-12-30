import { Capacitor, registerPlugin } from "@capacitor/core";

const Scan = registerPlugin("EzPlyScan");
export const isAndroid = Capacitor.getPlatform() === "android";

const toItem = (m) => ({
  id: m.path || m.id, name: m.name, folder: m.folderName, audio: m.mimeType.startsWith("audio"),
  url: Capacitor.convertFileSrc(m.path || m.uri),
  file: { size: m.size, lastModified: m.dateModified, type: m.mimeType },
  native: { uri: m.uri, path: m.path },
});

// Returns null in a browser, so the UI falls back to <input type="file">
export async function findAll() {
  if (!isAndroid) return null;
  const p = await Scan.checkAndRequestPermissions();
  if (!p.granted) throw new Error("Allow access to videos and audio, then tap Find all again.");
  return (await Scan.scanAllMedia()).files.map(toItem);
}
export const rename = (item, newName) => Scan.renameMediaFile({ ...item.native, newName });
export const remove = (item) => Scan.deleteMediaFile({ ...item.native });
