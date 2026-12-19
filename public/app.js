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
        413: "Filen är för stor eller tom.",
        415: "Filformatet stöds inte.",
        429: "För många försök. Vänta en minut.",
        507: "Utrymmet för bilagor är fullt. Kontakta driftansvarig.",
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
      [
        ["username", "Användarnamn", "text", 40],
        ["password", "Lösenord", "password", 32],
        ["code", "Kod från autentiseringsapp", "text", 6],
      ],
      "Logga in",
      async (b) => {
        auth = await api("/login", b);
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
let handlers = [];
async function signOut() {
  const previous = auth;
  home();
  if (staff && previous.token) await api("/logout", previous);
}

function assignmentForm(id, label) {
  const options = Object.fromEntries(
    handlers.map((username) => [username, username]),
  );
  form(
    [["recipient", "Handläggare", { "": "Välj handläggare", ...options }]],
    label,
    async (fields) => {
      await api("/assign", { id, ...fields });
      await inbox();
    },
  );
}

function retentionOverview(assigned, today) {
  page("Gallringsöversikt");
  add("p", "Här visas planerade gallringsdatum för dina tilldelade ärenden.");
  const planned = assigned
    .filter((r) => r.purgeOn)
    .sort((a, b) => a.purgeOn.localeCompare(b.purgeOn));
  const pending = assigned.filter((r) => r.status === "closed" && !r.purgeOn);
  if (!planned.length && !pending.length)
    add("p", "Inga stängda ärenden att visa.");
  for (const r of planned) {
    const due = r.purgeOn <= today ? " · Dags att gallra" : "";
    button(r.purgeOn + due + " · " + r.title, () => show(r.id));
  }
  if (pending.length) add("h2", "Äldre ärenden utan registrerat avslut");
  for (const r of pending) button(r.title, () => show(r.id));
  button("Mina ärenden", inbox);
}

function showClosure(r) {
  add("h2", "Avslut och gallring");
  if (r.closure) {
    const { closedOn, handler, note, purgeOn } = r.closure;
    add(
      "p",
      "Uppföljningen avslutades " + closedOn + " · Registrerat av " + handler,
    );
    add("article", note);
    add("p", "Planerat gallringsdatum " + purgeOn);
  } else {
    const legacy = r.status === "closed";
    if (legacy) add("p", "Ange när uppföljningen faktiskt avslutades.");
    const fields = [
      ["note", "Intern avslutsanteckning", "textarea", 3000],
      ["purgeOn", "Planerat gallringsdatum", "date"],
    ];
    if (legacy)
      fields.unshift(["closedOn", "Datum då uppföljningen avslutades", "date"]);
    add(
      "p",
      "Välj ett datum utifrån hur länge uppgifterna behöver sparas. Senast två år efter avslutad uppföljning. Datumen räknas i UTC.",
    );
    const f = form(
      fields,
      legacy ? "Registrera avslutet" : "Avsluta uppföljningen",
      async (b) => show(r.id, await api("/close", { id: r.id, ...b })),
    );
    f.elements.purgeOn.min = legacy ? r.created.slice(0, 10) : r.today;
    if (legacy) {
      f.elements.closedOn.min = r.created.slice(0, 10);
      f.elements.closedOn.max = r.today;
      f.elements.closedOn.onchange = () => {
        f.elements.purgeOn.min = f.elements.closedOn.value;
      };
    }
  }
  if (r.status === "closed") {
    button("Återuppta uppföljningen", async () =>
      show(
        r.id,
        await api("/status", { id: r.id, status: "under_investigation" }),
      ),
    );
  }
}

async function inbox() {
  const {
    assigned,
    queue,
    handlers: directory,
    today,
    reminders,
  } = await api("/list");
  handlers = directory;
  page("Mina ärenden");
  button("Logga ut", signOut);
  button("Gallringsöversikt", () => retentionOverview(assigned, today));
  add("h2", "Påminnelser");
  add(
    "p",
    [
      "Att fördela (" + reminders.unassigned + ")",
      "Bekräftelser (" + reminders.acknowledgement + ")",
      "Återkopplingar (" + reminders.feedback + ")",
    ].join(" · "),
  );
  add("small", "Frister som har passerat eller infaller inom sju dagar.");
  if (!assigned.length) add("p", "Inga tilldelade ärenden.");
  for (const r of assigned)
    button(
      r.title + " · " + statuses[r.status] + " · " + r.created.slice(0, 10),
      () => show(r.id),
    );
  if (queue.length) {
    add("h2", "Ärenden att fördela");
    for (const item of queue) {
      add(
        "p",
        item.id +
          (item.previous ? " · Tidigare tilldelat " + item.previous : ""),
      );
      assignmentForm(item.id, "Tilldela ärendet");
    }
  }
  button("Uppdatera", inbox);
}

function rawOffset(text, selectionOffset) {
  let index = 0;
  for (let offset = 0; offset < selectionOffset; offset++) {
    // A textarea displays CRLF as one line break. The server stores the original.
    if (text[index] === "\r" && text[index + 1] === "\n") index++;
    index++;
  }
  return index;
}

function showRedaction(record) {
  page("Ta bort en uppgift");
  add("p", "Välj textfält och markera den uppgift som ska tas bort.");
  const content = {
    title: { label: "Rubrik", text: record.title },
    description: { label: "Beskrivning", text: record.description },
    ...(record.closure
      ? {
          "closure-note": {
            label: "Intern avslutsanteckning",
            text: record.closure.note,
          },
        }
      : {}),
  };
  record.messages.forEach((message, index) => {
    content["message:" + index] = {
      label: "Meddelande " + (index + 1) + " · " + stamp(message.at),
      text: message.text,
    };
  });
  const f = add("form", "");
  const fieldLabel = add("label", "Textfält", f);
  const fields = add("select", "", fieldLabel);
  for (const [target, { label }] of Object.entries(content))
    add("option", label, fields).value = target;
  const textLabel = add("label", "Originaltext", f);
  const original = add("textarea", "", textLabel);
  original.readOnly = true;
  original.spellcheck = false;
  const preview = add("p", "", f);
  preview.setAttribute("aria-live", "polite");
  const submit = add("button", "Ta bort markerad text", f);
  let selection;
  function showSelection() {
    const { text } = content[fields.value];
    const start = rawOffset(text, original.selectionStart);
    const end = rawOffset(text, original.selectionEnd);
    selection = text.slice(start, end).trim() ? { start, end } : null;
    preview.textContent = selection
      ? "Resultat efter borttagning\n" +
        text.slice(0, start) +
        "[Uppgift borttagen]" +
        text.slice(end)
      : "Markera en del av texten för att förhandsgranska ändringen.";
    submit.disabled = !selection;
  }
  function showOriginal() {
    original.value = content[fields.value].text;
    original.setSelectionRange(0, 0);
    showSelection();
  }
  fields.onchange = showOriginal;
  original.onselect = showSelection;
  original.onkeyup = showSelection;
  original.onmouseup = showSelection;
  showOriginal();
  f.onsubmit = (event) => {
    event.preventDefault();
    if (!selection) return;
    const target = fields.value;
    const { start, end } = selection;
    run(async () =>
      show(
        record.id,
        await api("/redact", {
          id: record.id,
          version: record.redactionVersions[target],
          target,
          start: String(start),
          end: String(end),
        }),
      ),
    );
  };
  button("Tillbaka till ärendet", () => show(record.id));
}

const auditLabels = {
  assign: "Tilldelade ärendet",
  transfer: "Lämnade över ärendet",
  case: "Öppnade ärendet",
  audit: "Öppnade åtkomstloggen",
  status: "Ändrade status",
  close: "Registrerade avslut och gallringsdatum",
  message: "Skickade meddelande",
  acknowledge: "Bekräftade mottagandet",
  "omit-acknowledgement": "Registrerade utebliven bekräftelse",
  feedback: "Lämnade återkoppling",
  redact: "Tog bort uppgift ur ärendet",
  "meeting-propose": "Föreslog en samtalstid",
  "meeting-answer": "Svarade på en föreslagen tid",
  "protocol-share": "Delade protokoll för granskning",
  "protocol-review": "Granskade protokollet",
  "file-upload": "Lade till en bilaga",
  "file-download": "Hämtade en bilaga",
};
async function showAudit(id) {
  const entries = await api("/audit", { id });
  page("Åtkomstlogg");
  add("p", "De senaste 100 händelserna.");
  for (const { actor, event, recipient, at } of entries)
    add(
      "p",
      [stamp(at), actor, auditLabels[event], recipient]
        .filter(Boolean)
        .join(" · "),
    );
  button("Tillbaka till ärendet", () => show(id));
}
const stamp = (s) => new Date(s).toLocaleString("sv-SE");
function showOral(record) {
  const { id, meeting, protocol } = record;
  const active = record.status !== "closed";
  const update = async (path, fields) =>
    show(id, await api(path, { id, ...fields }));
  add("h2", "Muntlig rapportering");
  if (meeting) {
    const labels = {
      proposed: "Föreslagen tid",
      accepted: "Tid bekräftad av rapportören",
      alternative: "Rapportören önskar en annan tid",
    };
    add(
      "p",
      labels[meeting.state] +
        " · " +
        stamp(meeting.time) +
        " · " +
        (meeting.mode === "in-person" ? "Fysiskt möte" : "Telefonsamtal"),
    );
    add("p", meeting.instructions);
    if (
      !staff &&
      active &&
      meeting.state === "proposed" &&
      Date.parse(meeting.time) > Date.now()
    ) {
      button("Bekräfta tiden", () =>
        update("/meeting-answer", { revision: meeting.id, answer: "accepted" }),
      );
      button("Be om en annan tid", () =>
        update("/meeting-answer", {
          revision: meeting.id,
          answer: "alternative",
        }),
      );
    }
  } else {
    add("p", "Ingen samtalstid har föreslagits.");
  }
  if (staff && active) {
    form(
      [
        ["time", "Tid och datum (lokal tid)", "datetime-local"],
        [
          "mode",
          "Samtalsform",
          { "in-person": "Fysiskt möte", phone: "Telefonsamtal" },
        ],
        [
          "instructions",
          "Mötesplats eller instruktioner för samtalet",
          "textarea",
          3000,
        ],
      ],
      "Föreslå en tid",
      ({ time, ...fields }) =>
        update("/meeting-propose", {
          ...fields,
          time: new Date(time).toISOString(),
          revision: meeting?.id ?? "",
        }),
    );
  }
  if (protocol) {
    const state = {
      review: "Inväntar rapportörens granskning",
      approved:
        "Godkänt av rapportören " +
        (protocol.reviewedAt ? stamp(protocol.reviewedAt) : ""),
      "correction-requested": "Rapportören har begärt rättelse",
    };
    add("h3", "Protokoll");
    add("p", state[protocol.state]);
    add("article", protocol.text);
    if (protocol.correction) add("article", protocol.correction);
    if (!staff && active && protocol.state === "review") {
      button("Godkänn protokollet", () =>
        update("/protocol-review", {
          revision: protocol.id,
          answer: "approved",
        }),
      );
      form(
        [["correction", "Vad behöver rättas?", "textarea", 3000]],
        "Begär rättelse",
        (fields) =>
          update("/protocol-review", {
            ...fields,
            revision: protocol.id,
            answer: "correction-requested",
          }),
      );
    }
  }
  if (
    staff &&
    active &&
    (!protocol || protocol.state === "correction-requested")
  ) {
    const f = form(
      [["text", "Protokoll från muntlig rapport", "textarea", 5000]],
      "Dela protokollet för granskning",
      (fields) =>
        update("/protocol-share", { ...fields, revision: protocol?.id ?? "" }),
    );
    if (protocol) f.elements.text.value = protocol.text;
  }
}

function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",", 2)[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function showFiles(record) {
  add("h2", "Bilagor");
  for (const file of record.files) {
    button(
      file.name + " · " + Math.ceil(file.size / 1024) + " kB",
      async () => {
        const result = await api("/file-download", {
          id: record.id,
          file: file.id,
        });
        const bytes = Uint8Array.from(atob(result.data), (char) =>
          char.charCodeAt(0),
        );
        const url = URL.createObjectURL(
          new Blob([bytes], { type: "application/octet-stream" }),
        );
        const link = document.createElement("a");
        link.download = result.name;
        link.href = url;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
    );
  }
  if (record.status === "closed" || record.files.length >= 3) return;
  add(
    "p",
    "Högst tre PDF-, PNG-, JPEG- eller TXT-filer, 512 KiB per fil. Filnamn och metadata kan röja identitet. Portalen rensar inte metadata och söker inte efter skadlig kod.",
  );
  const f = form(
    [["file", "Välj bilaga", "file"]],
    "Ladda upp bilaga",
    async ({ file }) => {
      if (!file?.size || file.size > 512 * 1024) throw { status: 413 };
      await show(
        record.id,
        await api("/file-upload", {
          id: record.id,
          name: file.name,
          data: await fileBase64(file),
        }),
      );
    },
  );
  f.elements.file.accept = ".pdf,.png,.jpg,.jpeg,.txt";
}

async function show(id, data) {
  const r = data || (await api("/case", { id }));
  page(r.title);
  add("small", statuses[r.status] + " · " + stamp(r.created) + " · " + r.id);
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
    if (!r.feedbackAt) add("p", "Ingen återkoppling är registrerad.");
    if (r.status !== "closed") {
      const { closed, ...openStatuses } = statuses;
      const f = form(
        [["status", "Status", openStatuses]],
        "Spara status",
        async (b) => show(id, await api("/status", { id, ...b })),
      );
      f.elements.status.value = r.status;
    }
  }
  if (r.type === "oral") showOral(r);
  showFiles(r);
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
  if (staff) {
    button("Ta bort en uppgift", () => showRedaction(r));
    showClosure(r);
    add("h2", "Överlämning");
    assignmentForm(id, "Lämna över ärendet");
    button("Visa åtkomstlogg", () => showAudit(id));
    button("Mina ärenden", inbox);
  }
  button("Logga ut", signOut);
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
