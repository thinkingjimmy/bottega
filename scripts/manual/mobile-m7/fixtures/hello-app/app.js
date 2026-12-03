/**
 * [INPUT]: The host SDK and the entry form.
 * [OUTPUT]: A paginated list updated on project database changes.
 * [POS]: Behavior of the Hello Ledger fixture.
 * [PROTOCOL]: Update this header when making changes.
 */

void (async () => {
  const sdk = window.bottega;
  const context = await sdk.init();
  document.body.dataset.appSurface = context.surface;
  const error = document.querySelector("#error");
  const showError = (cause) => {
    error.hidden = false;
    error.textContent = cause.message;
  };
  const { db } = sdk;
  if (!(await db.tables()).some(({ name }) => name === "entries")) {
    await db.migrate({
      name: "create_entries",
      sql: "CREATE TABLE IF NOT EXISTS entries (id INTEGER PRIMARY KEY, label TEXT NOT NULL)",
      tables: [{ name: "entries", description: "Entries saved in Hello Ledger." }],
    });
  }
  const entries = document.querySelector("ul");
  const previous = document.querySelector("#previous");
  const next = document.querySelector("#next");
  const pageLabel = document.querySelector("#page");
  const form = document.querySelector("form");
  const entry = document.querySelector("#entry");
  const submit = form.querySelector('button[type="submit"]');
  const limit = 3;
  let offset = 0;
  let request = 0;

  const refresh = async () => {
    const current = ++request;
    const { rows, hasMore } = await db.query("SELECT label FROM entries ORDER BY id DESC", [], {
      limit,
      offset,
    });
    if (current !== request) return;
    entries.replaceChildren(
      ...rows.map(({ label }) => {
        const item = document.createElement("li");
        item.textContent = label;
        return item;
      }),
    );
    previous.disabled = offset === 0;
    next.disabled = !hasMore;
    pageLabel.textContent = String(offset / limit + 1);
  };
  previous.addEventListener("click", () => {
    offset -= limit;
    void refresh().catch(showError);
  });
  next.addEventListener("click", () => {
    offset += limit;
    void refresh().catch(showError);
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const label = entry.value.trim();
    if (!label) return;
    submit.disabled = true;
    try {
      await db.exec("INSERT INTO entries (label) VALUES (?)", [label]);
      entry.value = "";
      offset = 0;
      await refresh();
    } catch (cause) {
      showError(cause);
    } finally {
      submit.disabled = false;
    }
  });
  db.subscribe(["entries"], refresh);
  await refresh();
  submit.disabled = false;
})().catch((cause) => {
  const error = document.querySelector("#error");
  error.textContent = cause.message;
  error.hidden = false;
});
