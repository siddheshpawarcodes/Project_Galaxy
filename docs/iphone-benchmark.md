# Running the GPU benchmark on an iPhone (Phase 1 condition 1)

Purpose: record real numbers from an iPhone 16 Pro (Safari / WebKit, Apple GPU) for the same tests that produced the Android
results in [phase0-results.md](phase0-results.md): shader compile cost per program, cube-face bake time at 512 px and 1024 px,
baked sphere versus direct procedural sphere, and the correctness stage. **Nothing is installed on the phone**; it is a web page
in Safari. Results are written to a folder on the Mac. Do this on a quiet Mac and with the phone unplugged from heavy tasks.

Safari is the interesting engine here: the Phase 0 findings say it compiles shaders slowly (up to 2-6 s for one huge program),
which is exactly what the Explore compile scheduler is designed around, so the numbers decide whether its "one small program per
frame" budget is enough on iOS.

## Steps (about 10 minutes)

1. Put the iPhone and the Mac on the **same Wi-Fi network**. Turn Low Power Mode **off** (it caps the frame rate and throttles the GPU).
   Set Auto-Lock to Never for the test, and keep the screen on and Safari in front for the whole run.
2. On the Mac, in a terminal tab in the project folder, start the bench server (it listens on the local network until you stop it):

   ```bash
   node tools/gpu-bench/serve.mjs --out ~/galaxy-bench-results --host 0.0.0.0 --port 8787
   ```

   It prints a line `Open on the phone: http://<Mac address>:8787/?auto=1&cold=1&label=<device>-run1`.
3. On the iPhone, open that address in **Safari** (not Chrome; every browser on iOS is WebKit, but Safari is the reference).
   Replace `<device>` with `iphone-16-pro`. iOS may ask to allow local network access for Safari: allow it.
4. The test starts by itself (`auto=1`) and the page shows a log. Leave the phone alone until it says the report was saved
   (about 1-2 minutes). Do not switch apps; backgrounding the tab stops the test.
5. Repeat the run **three times**, changing the label to `iphone-16-pro-run2` and `-run3`. For each run force-close Safari first
   (swipe it away) so the shader cache is cold; `cold=1` also salts the shader source so the browser's shader cache cannot be reused.
6. Stop the server with Ctrl+C when done (it should not stay open on the network).
7. Summarise:

   ```bash
   node tools/gpu-bench/summarize.mjs ~/galaxy-bench-results
   ```

   Send me the folder path (or run the command and paste the table). I record the actual figures in `docs/phase0-results.md`.

## What gets recorded and what is not

The page posts its own report (timings, GPU/driver strings from `WEBGL_debug_renderer_info`, WebGL capabilities, whether
`KHR_parallel_shader_compile` exists) to the server you started; the file name uses only the label you typed. No account, no
tracking, nothing leaves your network. Please do not put personal names in the label.

## If it does not load

- The page times out: the Mac firewall may be blocking Node. Allow incoming connections for it once, or tether the phone to the
  Mac's Internet Sharing and use the address the server prints.
- The tab reloads by itself mid-run: iOS killed it for memory. Note it in the label (`-reloaded`), it is itself a result (the
  1024 px face run is the largest allocation).
- Numbers wildly slower than the Android phone on the very first program only: expected (Safari's cold compile). That is the
  figure the scheduler's budget is checked against.

## Still on the validation list before the final release

Budget Android phone, iPad (6th gen), iPhone (this run), and **sustained-load and thermal** runs (10 minutes continuous
flying with Explore open, watching the frame time and the quality governor's step-downs). These need the physical devices
and are not replaced by the headless numbers.
