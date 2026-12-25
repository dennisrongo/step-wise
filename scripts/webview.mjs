// Drives the app's page over the debugging port of WebView2, for check-update.mjs.
// Windows only: the web views of the other systems have no such port.
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export async function connect(port, label = "main") {
  for (let i = 0; i < 150; i++, await wait(200)) {
    const targets = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    for (const t of targets.filter((t) => t.type === "page")) {
      const page = await attach(t.webSocketDebuggerUrl);
      const window = await page
        .run("window.__TAURI_INTERNALS__?.metadata.currentWindow.label")
        .catch(() => null);
      if (window === label) return page;
      page.close();
    }
  }
  throw new Error(`the window "${label}" did not open`);
}

async function attach(address) {
  const socket = new WebSocket(address);
  await new Promise((done, fail) => Object.assign(socket, { onopen: done, onerror: fail }));
  let last = 0;
  const waiting = new Map();
  /** Errors in the page. */
  const problems = [];
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (method === "Runtime.exceptionThrown") {
      const { exception, text } = params.exceptionDetails;
      problems.push(exception?.description ?? exception?.value ?? text);
    }
    if (method === "Runtime.consoleAPICalled" && params.type === "error") {
      problems.push(params.args.map((a) => a.value ?? a.description).join(" "));
    }
    waiting.get(id)?.({ result, error });
    waiting.delete(id);
  };
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      waiting.set(++last, ({ result, error }) =>
        error ? fail(new Error(error.message)) : done(result),
      );
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) {
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
    return result.value;
  };
  const until = async (expression, ms = 10_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
      if (await run(expression)) return;
    }
    throw new Error(`this did not happen: ${expression}`);
  };
  await send("Runtime.enable");
  return {
    run,
    until,
    problems,
    close: () => socket.close(),
    /** Press the button with this text or label, in the sheet if one is open. */
    click: async (text) => {
      const button = `[...(document.querySelector("[role=dialog]") ?? document).querySelectorAll("button")]
        .find((b) => !b.disabled && [b.textContent.trim(), b.ariaLabel].includes(${JSON.stringify(text)}))`;
      await until(`!!${button}`);
      await run(`${button}.click()`);
    },
  };
}
