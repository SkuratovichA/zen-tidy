const api = browser.zenTidy;

async function loadSettings() {
  const settings = await api.getSettings();
  for (const field of document.querySelectorAll("[data-setting]")) {
    const name = field.dataset.setting;
    if (field.type === "checkbox") field.checked = settings[name];
    else field.value = settings[name];
    field.addEventListener("change", () => api.setSetting(name, field.type === "checkbox" ? field.checked : field.value));
  }
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function renderMemory() {
  const root = document.getElementById("memory");
  root.replaceChildren();
  let spaces = [];
  try {
    spaces = JSON.parse(await api.getMemory());
  } catch (error) {
    root.append(element("small", String(error.message ?? error)));
    return;
  }
  if (!spaces.length) {
    root.append(element("small", "Nothing remembered yet."));
    return;
  }
  for (const { id, name, examples } of spaces) {
    const box = element("div", "", "space");
    const header = element("header");
    header.append(element("span", name));
    const clear = element("button", "Forget this space");
    clear.addEventListener("click", async () => {
      await api.clearMemory(id);
      renderMemory();
    });
    header.append(clear);
    box.append(header);
    for (const { name: groupName, tabs, corrected, more } of examples) {
      const example = element("div", "", "example");
      const title = element("div", groupName, "name");
      if (corrected) title.append(element("span", " (corrected by you)", "corrected"));
      example.append(title);
      const list = element("ul");
      for (const tab of tabs) list.append(element("li", tab.url ? `${tab.title} (${tab.url})` : tab.title));
      if (more) list.append(element("li", "..."));
      example.append(list);
      box.append(example);
    }
    root.append(box);
  }
}

loadSettings();
renderMemory();
