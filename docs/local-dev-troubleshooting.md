# Local Development Troubleshooting

This guide helps you set up and run **NodeFlow** locally across **Windows**, **macOS**, and **Linux**, and solve common ES module, line-ending, and check-suite issues.

---

## 1. Check the Node.js Requirement

NodeFlow requires **Node.js `>= 20.0.0`** (see `"engines"` in `package.json`). CI runs on Node.js `20`.

Check your installed versions:

```bash
node -v
npm -v
```

If `node` is missing or older than `v20.0.0`:

- Install the current LTS release from [nodejs.org](https://nodejs.org/), or
- Use a version manager such as [`nvm`](https://github.com/nvm-sh/nvm) (macOS/Linux), [`nvm-windows`](https://github.com/coreybutler/nvm-windows) (Windows), or [`fnm`](https://github.com/Schniz/fnm) (cross-platform), then switch to Node 20+.

Restart your terminal after installing or switching versions so your `PATH` updates.

---

## 2. Install Dependencies

From the repository root (the folder containing `package.json`), install the dev dependencies (`eslint` and `prettier`):

```bash
npm install
```

In CI (or when you want an exact, clean install from `package-lock.json`), `npm ci` is used instead.

---

## 3. Why `file://` Fails (ES Modules and CORS)

NodeFlow uses native browser ES modules with no build step:

- `index.html` loads `<script type="module" src="src/main.js"></script>`.
- `src/main.js` imports `./router.js` and fetches `./data/catalog.json`.

When you double-click `index.html`, the browser opens it with a `file://` URL. For security reasons, browsers treat `file://` pages as an opaque (`null`) origin and block:

1. **ES module imports** (`<script type="module">`, `import ... from ...`) due to CORS restrictions.
2. **`fetch()` requests** to local JSON files like `./data/catalog.json`.

As a result, the app may fail to initialize, stay stuck on `Loading catalog...`, or show `Could not load the catalog.`, with CORS errors in the browser DevTools console.

Always serve NodeFlow over **`http://`** using a local static server.

---

## 4. Run NodeFlow Locally with `npm start`

From the repository root:

```bash
npm start
```

This runs `npx serve .` (configured in `package.json`). Note that `serve` is not listed in `devDependencies`, so `npx` may download it the first time you run the command.

1. Wait for `serve` to print the local `http://` URL (typically `http://localhost:3000`).
2. Open that URL in your browser.
3. Press `Ctrl+C` in the terminal to stop the server.

### Alternatives

- **Use a different port** if the default port is already in use:

  ```bash
  npx serve -l 3001 .
  ```

- **Use Python's built-in HTTP server** (useful offline if `serve` is not cached):

  ```bash
  # Windows (py launcher) or environments where python is Python 3
  python -m http.server 8000

  # macOS / Linux (or when only python3 is available)
  python3 -m http.server 8000
  ```

  Then open `http://localhost:8000`.

---

## 5. OS-Specific Troubleshooting

### Windows

- **PowerShell blocks `npm` or `npx` (`running scripts is disabled on this system`):**
  Run the `.cmd` shims instead (no execution-policy change required):

  ```powershell
  npm.cmd install
  npm.cmd start
  ```

  You can also use `npx.cmd` directly, or run the standard commands from Command Prompt (`cmd`) or Git Bash.

- **`python` opens the Microsoft Store instead of running Python:**
  Use `npm start`, or run `py -m http.server 8000` if the Python launcher is installed.

- **Port already in use:**
  Pick another port (`npx serve -l 3001 .`), or find and stop the process using port `3000`:

  ```powershell
  netstat -ano | findstr :3000
  taskkill /PID <PID> /F
  ```

- **Windows Firewall prompt:**
  `serve` listens on local interfaces. You can safely allow it on **Private networks** only, or bind strictly to localhost:

  ```powershell
  npx serve -l tcp://127.0.0.1:3000 .
  ```

- **CRLF vs LF line-ending warnings in Prettier:**
  See [Windows CRLF vs LF Line Endings with Prettier](#6-windows-crlf-vs-lf-line-endings-with-prettier) below.

### macOS

- **`python: command not found`:**
  Use `python3 -m http.server 8000` instead, or use `npm start`.

- **Wrong Node.js version from Homebrew or `nvm`:**
  Run `which node` and `node -v` to confirm your shell is picking up Node.js `>= 20`.

- **Port already in use:**
  Use another port (`npx serve -l 3001 .`), or check what is using port `3000`:

  ```bash
  lsof -i :3000
  kill <PID>
  ```

- **`EACCES` permission errors:**
  Avoid `npm install -g` with `sudo`. Use `npm install` locally and `npx` (which `npm start` already does).

### Linux

- **Distro `nodejs` package is older than v20:**
  Some distribution repositories ship older Node versions. Check `node -v`; if it is below `v20.0.0`, install Node 20+ using `nvm`, `fnm`, NodeSource, or official binaries.

- **`python: command not found`:**
  Use `python3 -m http.server 8000` or `npm start`.

- **Port already in use:**
  Pick another port (`npx serve -l 3001 .`), or inspect port `3000`:

  ```bash
  ss -tulpn | grep :3000
  ```

- **Case-sensitive file paths:**
  Linux filesystems (and GitHub Pages) are case-sensitive. Imports and fetches like `./router.js` and `./data/catalog.json` must match exact filename casing, even if they appear to work on Windows or macOS.

---

## 6. Windows CRLF vs LF Line Endings with Prettier

This repository expects **LF (`\n`)** line endings:

- `.editorconfig` sets `end_of_line = lf` (with UTF-8, 2-space indentation, and a final newline).
- `.prettierrc.json` does not override `endOfLine`, so Prettier defaults to `lf`.

On Windows, Git often defaults to `core.autocrlf=true`, which checks out LF files from the repository as **CRLF (`\r\n`)** in your working tree. These line-ending differences can cause local formatting inconsistencies — `npm run format` (and therefore `npm run check`) may report formatting warnings on unchanged files locally, even when their actual formatting matches Prettier and Git stores LF in the repository.

### How to Check If This Is Happening

Run Prettier with `auto` line endings to verify whether only line endings differ:

```bash
npx prettier --check --end-of-line auto .
```

If that passes while `npm run format` warns on unchanged files, your working copy has CRLF line endings. You can confirm this with:

```bash
git config --get core.autocrlf
git ls-files --eol README.md
```

### How to Fix It

1. **Use LF in your editor:** Make sure your editor respects `.editorconfig` (in VS Code, install the **EditorConfig for VS Code** extension or set `"files.eol": "\n"`).
2. **Avoid losing uncommitted work when fixing line endings:** Set Git's `core.autocrlf` option locally for this repository so future checkouts keep LF:

   ```bash
   git config --local core.autocrlf false
   ```

   If existing files in your working tree already use CRLF, prefer converting only the file(s) you are editing to LF in your editor (or run `npx prettier --write <path/to/file>` on just those files). Before changing or re-checking out any other files, check `git status` and commit or stash your uncommitted work first — or make a fresh clone after configuring `core.autocrlf`.

> **Tip:** Avoid running `npm run format:write` on the entire repo just to silence CRLF warnings — check `git diff --stat` afterward so you do not commit unrelated whitespace changes.

---

## 7. Run `npm run check`

Before opening a PR, run the full check suite from the repository root:

```bash
npm run check
```

In `package.json`, `npm run check` runs four commands in order and stops at the first failure:

```text
npm run validate && npm run lint && npm run format && npm test
```

| Command            | Underlying Script                  | What It Checks                                                            |
| :----------------- | :--------------------------------- | :------------------------------------------------------------------------ |
| `npm run validate` | `node scripts/validate-content.js` | Validates `data/catalog.json`, `cases/*.json`, and `src/labs/*/meta.json` |
| `npm run lint`     | `eslint .`                         | Lints `.js` files and keeps `src/sim/` DOM-free and deterministic         |
| `npm run format`   | `prettier --check .`               | Checks formatting (fix with `npm run format:write`)                       |
| `npm test`         | `node --test tests/*.test.js`      | Runs Node's built-in test runner against unit and smoke tests             |

> **Note:** On GitHub Actions (`.github/workflows/ci.yml`), CI runs `npm ci`, `npm run lint`, `npm run format`, and `npm test` on `ubuntu-latest` with Node.js `20`. Run `npm run check` locally so content validation is checked too.

---

## 8. Common Problems and Solutions

| Symptom / Error                                                               | Likely Cause                                                   | Solution                                                                                                    |
| :---------------------------------------------------------------------------- | :------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------- |
| Stuck on `Loading catalog...`, `Could not load the catalog.`, or CORS error   | Opened `index.html` directly over `file://`                    | Stop opening the file directly; run `npm start` and open the `http://` URL                                  |
| Directory listing or 404 when serving                                         | Server started from the wrong folder                           | Run `npm start` from the repo root (the folder containing `index.html` and `package.json`)                  |
| `node: command not found` or `node --test` fails                              | Node.js is missing or older than v20                           | Install Node.js `>= 20` and restart your terminal                                                           |
| `eslint` or `prettier` command not found                                      | Dependencies not installed                                     | Run `npm install` from the repo root                                                                        |
| `npm run format` warns on all unchanged files (Windows)                       | Git checked out files with CRLF instead of LF                  | See [section 6](#6-windows-crlf-vs-lf-line-endings-with-prettier)                                           |
| `npx serve .` hangs or fails offline                                          | `npx` cannot reach npm registry to fetch `serve`               | Connect to the internet once, or use `python -m http.server 8000` / `python3 -m http.server 8000`           |
| `EADDRINUSE` / port already in use                                            | Another process is listening on port `3000`                    | Run `npx serve -l 3001 .` or stop the process using that port                                               |
| Changes do not appear in the browser                                          | Browser cache served an older file                             | Hard-refresh (`Ctrl+Shift+R` on Windows/Linux, `Cmd+Shift+R` on macOS) or disable cache in DevTools         |
| 404 for a JS/JSON file on Linux or GitHub Pages                               | Filename casing mismatch                                       | Match the exact uppercase/lowercase spelling in the import or `fetch()` path                                |
| `npm run lint` error about `window`, `document`, `Math.random`, or `Date.now` | Non-pure or non-deterministic API used inside `src/sim/`       | Remove DOM/storage globals and use `ctx.rng()` and `ctx.clockMs` instead (see `eslint.config.js`)           |
| `npm run validate` fails                                                      | Invalid JSON, missing field, bad/duplicate ID, or non-HTTP URL | Fix the reported file and field (IDs must be lowercase kebab-case and unique; links must be `http`/`https`) |
