import { strToU8, zip, type Zippable } from "fflate";

/** clab-viewer's own files, served next to the app by the `clab-viewer-files` plugin in vite.config.ts. */
const VIEWER_BASE = `${import.meta.env.BASE_URL}clab-viewer/`;

let component: Promise<void> | null = null;

/** Load the `<clab-topology>` element once, for the preview. */
export function loadViewerComponent(): Promise<void> {
  component ??= new Promise<void>((resolve, reject) => {
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = `${VIEWER_BASE}component.css`;
    const script = document.createElement("script");
    script.type = "module";
    script.src = `${VIEWER_BASE}component.mjs`;
    script.onload = () => resolve();
    script.onerror = () => {
      component = null;
      reject(new Error("The diagram viewer could not be loaded"));
    };
    document.head.append(style, script);
  });
  return component;
}

async function fetchOk(name: string): Promise<Response> {
  const response = await fetch(VIEWER_BASE + name);
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  return response;
}

/** A zip with `pages` and the viewer they load from `viewer/`. */
export async function zipWithViewer(pages: Record<string, string>): Promise<Blob> {
  const names = (await (await fetchOk("files.json")).json()) as string[];
  const files: Zippable = Object.fromEntries(Object.entries(pages).map(([name, content]) => [name, strToU8(content)]));
  await Promise.all(names.map(async (name) => {
    files[`viewer/${name}`] = new Uint8Array(await (await fetchOk(name)).arrayBuffer());
  }));
  const data = await new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    zip(files, (error, result) => (error ? reject(error) : resolve(new Uint8Array(result))));
  });
  return new Blob([data], { type: "application/zip" });
}
