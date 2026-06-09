# Examples

```bash
xmd render basics.xmd                  # markdown, divs/columns/callouts, raw html
xmd render computation.xmd --run       # python cells: build/echo/eval + inline
cd custom-handler && xmd render doc.xmd # a custom {badge} handler via xmd.config.ts
```

`--run` executes cells (needs the relevant interpreter, e.g. `python3`).
The custom-handler example loads `xmd.config.ts` from the working directory.
