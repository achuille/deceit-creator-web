# Deceit skin kits

[Open the tool](https://achuille.github.io/deceit-creator-web/)

Search a model, open its source preview, or download its Photoshop/Blender kit.
The artist ZIPs require access to the private Deceit Creator repository.

The public preview data is pinned independently from the website. Existing kit
releases remain unchanged. These are browser source previews; full native shader
and animation blending parity is not established.

## Plan a download

Select **Add to list** on a model, or open [Kit list](docs/plan.html) on the
same site. The preview link remembers the model and its selected part. Search
by model, family, component or pack. A magazine is included with its parent
model. Check the family when two models have the same name.

The total counts each distinct ZIP once, in decimal units. A list is local to
this browser tab. **Save list** exports the selected model identities as
`kit-list.json`. **Add from JSON** merges another selection from this release.
You can undo a merge, remove a pack, or clear the list. The file contains no
download URLs, local paths or verification results.

The hosted picker uses the catalog and its current kit links. Access to the
private repository is still required for downloads. It does not retrieve the
large ZIPs in the background.

## Make a private offline edition

The optional version adds Windows receiver sizes and checks local ZIPs against
release records. Keep the output and the verification manifest outside the site
and outside this repository. Generate the manifest in a private checkout of
Deceit Creator with `python3 tools/kits.py manifest`. Use the unpacked
`hash-wasm` 4.12.0 npm package. The builder checks the library and license
before embedding them.

```sh
node tools/build-plan.mjs --manifest /private/manifest.json --hash-wasm /private/node_modules/hash-wasm --output /private/Creator.html
```

Open the file locally. Choose or drop the original ZIPs, including files with
changed names. The page reads at most 2 MiB per step and transfers each block
to a worker. It never extracts a ZIP or uploads a file. Download links open
GitHub only when you activate them. The file forbids data requests.

The check compares each file with the names, sizes and SHA-256 values recorded
when the edition was built. A successful result describes the file at the
time of the check. Choosing the same name again replaces its previous result.
Cancelling a batch keeps earlier results. Reloading clears all checks. A saved
list contains the models only. Choose whether to include receivers on this
device.

## Test

Use Node.js 22 or newer. The first command checks the catalog and all
combinations of packs. The browser test uses a mock origin and does not
download any preview images, models or kits. Choose `chromium`, `firefox` or
`webkit`. Set `CREATOR_LOCAL` to an offline edition to include the local
verification and cancellation tests with synthetic input.

```sh
node --test tests/plan.test.mjs
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node tests/browser.cjs chromium
```
