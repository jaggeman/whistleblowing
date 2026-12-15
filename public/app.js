const view = document.querySelector("#view"),
  error = document.querySelector("#error");
const statuses = {
  open: "Öppet",
  under_investigation: "Utreds",
  resolved: "Åtgärdat",
  closed: "Stängt",
};
let staff = false,
  auth = {},
  busy = false;
function add(tag, text, parent = view) {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}
function page(title) {
  view.replaceChildren();
  error.textContent = "";
  add("h1", title);
  window.scrollTo(0, 0);
}
function button(text, fn) {
  const e = add("button", text);
  e.className = "secondary";
  e.onclick = () => run(fn);
}
async function run(fn) {
  if (busy) return;
  busy = true;
  error.textContent = "";
  try {
    await fn();
  } catch (e) {
    error.textContent =
      {
        403: "Kontrollera dina inloggningsuppgifter.",
        409: "Åtgärden går inte att utföra i ärendets nuvarande läge.",
        429: "För många försök. Vänta en minut.",
        400: "Kontrollera alla fält.",
      }[e.status] || "Något gick fel. Kontrollera anslutningen.";
  } finally {
    busy = false;
  }
}
async function api(path, body) {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...auth, ...body }),
  });
  if (!res.ok) throw res;
  return res.json();
}
function form(fields, submit, fn) {
  const f = add("form", "");
  f.autocomplete = "off";
  for (const [name, title, type, length] of fields) {
    const label = add("label", title, f);
    const el = add(
      typeof type === "object"
        ? "select"
        : type === "textarea"
          ? "textarea"
          : "input",
      "",
      label,
    );
    if (el.tagName === "SELECT")
      for (const [k, v] of Object.entries(type)) add("option", v, el).value = k;
    if (el.tagName === "INPUT") el.type = type;
    el.required = name !== "description";
    el.name = name;
    el.spellcheck = false;
    if (length) el.maxLength = length;
  }
  add("button", submit, f);
  f.onsubmit = (e) => {
    e.preventDefault();
    run(() => fn(Object.fromEntries(new FormData(f))));
  };
  return f;
}
function home() {
  auth = {};
  if (staff) {
    page("Handläggning");
    form(
      [["token", "Handläggarnyckel", "password", 64]],
      "Visa ärenden",
      async (b) => {
        auth = b;
        await inbox();
      },
    );
    return;
  }
  page("Rapportera ett missförhållande");
  add(
    "p",
    "Du behöver inget konto. Undvik uppgifter som kan identifiera dig. Nätverket och driftmiljön kan lämna spår.",
  );
  button("Följ upp ett ärende", login);
  const f = form(
    [
      [
        "type",
        "Hur vill du rapportera?",
        { written: "Skriftligt", oral: "Begär ett samtal via ärendetråden" },
      ],
      ["title", "Rubrik", "text", 200],
      [
        "description",
        "Beskrivning (frivillig vid samtalsbegäran)",
        "textarea",
        5000,
      ],
    ],
    "Skicka rapport",
    async (b) => {
      auth = await api("/submit", b);
      page("Rapporten är mottagen");
      add(
        "p",
        "Spara båda uppgifterna på en säker plats. Koden visas bara här och kan inte återställas. Återkom själv för att läsa svar och avtala om eventuella samtal.",
      );
      const card = add("article", "");
      for (const [name, value] of [
        ["Ärendenummer", auth.id],
        ["Kod", auth.pin],
      ]) {
        add("p", name, card);
        add("code", value, card);
      }
      button("Öppna ärendet", () => show(auth.id));
      button("Avsluta", home);
    },
  );
  const required = () => {
    f.elements.description.required = f.elements.type.value === "written";
  };
  f.elements.type.onchange = required;
  required();
}
function login() {
  page("Följ upp ett ärende");
  form(
    [
      ["id", "Ärendenummer", "text", 24],
      ["pin", "Kod", "password", 64],
    ],
    "Öppna",
    async (b) => {
      auth = b;
      await show(b.id);
    },
  );
  button("Tillbaka", home);
}
async function inbox() {
  const rows = await api("/list");
  page("Ärenden");
  button("Logga ut", home);
  if (!rows.length) add("p", "Inga rapporter ännu.");
  for (const r of rows)
    button(
      r.title + " · " + statuses[r.status] + " · " + r.created.slice(0, 10),
      () => show(r.id),
    );
  button("Uppdatera", inbox);
}
const stamp = (s) => new Date(s).toLocaleString("sv-SE");
async function show(id, data) {
  const r = data || (await api("/case", { id }));
  page(r.title);
  add("small", statuses[r.status] + " · " + stamp(r.created) + " · " + r.id);
  if (r.type === "oral")
    add("p", "Samtal önskas. Kom överens om kontaktväg i tråden.");
  add("article", r.description);
  if (r.acknowledgedAt)
    add("p", "Mottagandet bekräftades " + stamp(r.acknowledgedAt));
  if (staff) {
    const omissionLabels = {
      declined: "Rapportören har avsagt sig bekräftelse",
      "identity-risk": "Bekräftelse kan röja rapportörens identitet",
    };
    if (r.acknowledgementOmission)
      add(
        "p",
        "Bekräftelse uteblir. " +
          omissionLabels[r.acknowledgementOmission] +
          ".",
      );
    if (!r.acknowledgedAt && !r.acknowledgementOmission) {
      add("p", "Bekräfta senast " + stamp(r.ackDue));
      if (r.status !== "closed") {
        button("Bekräfta mottagandet", async () =>
          show(id, await api("/acknowledge", { id })),
        );
        form(
          [
            [
              "reason",
              "Skäl att avstå från bekräftelse",
              { "": "Välj skäl", ...omissionLabels },
            ],
          ],
          "Registrera utebliven bekräftelse",
          async (b) =>
            show(id, await api("/omit-acknowledgement", { id, ...b })),
        );
      }
    }
    if (r.feedbackAt)
      add("p", "Första återkopplingen lämnades " + stamp(r.feedbackAt));
    if (r.feedbackDue) {
      const label =
        r.acknowledgedAt || r.acknowledgementOmission
          ? "Återkopplingsfrist"
          : "Återkopplingsfrist om bekräftelse uteblir";
      add("p", label + " · " + stamp(r.feedbackDue));
    } else {
      add(
        "p",
        "Bedöm när återkoppling ska lämnas om rapportören avsagt sig bekräftelse.",
      );
    }
    const f = form(
      [["status", "Status", statuses]],
      "Spara status",
      async (b) => show(id, await api("/status", { id, ...b })),
    );
    f.elements.status.value = r.status;
  }
  for (const m of r.messages) {
    const card = add("article", "");
    add(
      "small",
      (m.kind === "feedback"
        ? "Återkoppling"
        : m.staff
          ? "Handläggare"
          : "Rapportör") +
        " · " +
        stamp(m.at),
      card,
    );
    add("p", m.text, card);
  }
  if (r.status !== "closed")
    form(
      [["text", "Nytt meddelande", "textarea", 3000]],
      "Skicka meddelande",
      async (b) => show(id, await api("/message", { id, ...b })),
    );
  if (staff && r.status !== "closed")
    form(
      [
        [
          "text",
          "Åtgärder vid uppföljningen och skälen för dem",
          "textarea",
          3000,
        ],
      ],
      "Lämna återkoppling",
      async (b) => show(id, await api("/feedback", { id, ...b })),
    );
  button("Hämta senaste svar", () => show(id));
  if (staff) button("Alla ärenden", inbox);
  button("Logga ut", home);
}
window.onpageshow = (e) => {
  if (e.persisted) location.reload();
};
run(async () => {
  const c = await (await fetch("/config")).json();
  staff = c.staff;
  document.querySelector("#org").textContent = c.org;
  home();
});
