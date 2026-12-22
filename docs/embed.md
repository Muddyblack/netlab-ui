# Embed a lab in a web page

Put an interactive diagram of a lab into your docs or blog: readers can pan, zoom and point at nodes and links. The page needs
no netlab-ui, no server and no account. The diagram is drawn by containerlab's
[clab-viewer](https://srl-labs.github.io/containerlab-app/docs/viewer/), which is included in the download.

Open the lab, press Ctrl+P and choose **Embed in a web page…**. The preview shows the diagram as readers will see it.

- **Download zip** has `index.html` (a page with only the diagram), `snippet.html` (the HTML to paste) and the `viewer/`
  folder both of them load.
- **Copy HTML** copies the same snippet.

## Add it to a site

1. Copy the `viewer/` folder to your site once, for example to `/assets/viewer/`. All diagrams share it.
2. In the dialog, enter that address under **Address of the viewer folder on your site**.
3. Paste the HTML into the page.

| Site | Where |
| --- | --- |
| MkDocs, Material for MkDocs, Zensical | `docs/assets/viewer/`; paste the HTML into the Markdown page |
| Hugo | `static/assets/viewer/`; raw HTML in Markdown needs `markup.goldmark.renderer.unsafe = true`, or use a shortcode |
| Docusaurus | `static/assets/viewer/`; Markdown pages are MDX, so load the page with an `<iframe src="…/index.html">` |
| Any other | anywhere it is served over HTTP(S). Opening `index.html` as a file does not work: browsers block its scripts |

To change a diagram later, open the lab and export it again.

## What the page contains

Only what the diagram shows: names of nodes, devices and interfaces, links, positions, icons, groups, texts and shapes. The
netlab topology itself, addresses, credentials, script buttons and node locations are left out. Freehand sketches are left out
too, because the viewer cannot draw them.

Interface names need netlab to have processed the topology once; until then the diagram has no link labels.
