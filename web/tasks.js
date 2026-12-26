const minute = () => day() + "T" + new Date().toTimeString().slice(0, 5);
const stamp = (v) => esc((v || "").replace("T", " "));
const dt = (v) => (v?.length === 10 ? v + "T09:00" : v || "");
const glyphs = [
  "code-xml",
  "bug",
  "book-open",
  "list-checks",
  "folder",
  "rocket",
  "layers",
  "cloud",
  "server",
  "cpu",
  "database",
  "flask-conical",
  "star",
  "target",
  "shield",
  "briefcase",
];
function mark(c) {
  return `<span style="color:${color(c.color)}">${icon(c.icon)}</span>`;
}
function setupCategories() {
  config.categories ??= ["开发任务", "问题分析", "调研", "其他任务"].map(
    (name, i) => ({ name, icon: glyphs[i], color: palette[i] }),
  );
  config.meta ??= [];
  types.splice(0, types.length, ...config.categories.map((c) => c.name));
  nav[0] = "任务看板";
  nav[7] = types[category] || types[0];
}
let category = 0;
function sidebar() {
  return `<label>工作空间</label>${btn("page:0", "columns-3", "任务看板")}${btn("page:1", "sun", "今日工作")}
<label>任务分类${compact("categoryNew", "plus", "添加分类")}</label>${config.categories.map((c, i) => `<div class="proj"><button data-act="category:${i}">${mark(c)}${esc(c.name)}</button>${compact("categoryEdit:" + i, "pencil", "编辑分类")}</div>`).join("")}
<div class="knowledge">${btn("page:4", "library", "知识库")}${btn("page:10", "files", "工作报告")}</div>`;
}
function identity(isProject, index) {
  let c = (isProject ? config.meta : config.categories)[index] || {
    name: "",
    color: palette[0],
    icon: "folder",
  };
  show(`<form class="identity"><h2>${index === undefined ? "新建" : "编辑"}${isProject ? "项目" : "分类"}</h2>${input("name", "名称", c.name)}
${isProject ? `<textarea name="description" maxlength="180" placeholder="简短描述"></textarea><label>优先级<select name="priority">${options(pri, 1)}</select></label>` : ""}
<label>图标</label><div class="symbols">${glyphs.map((g) => `<label><input type="radio" name="symbol" value="${g}" ${g === c.icon ? "checked" : ""}>${icon(g)}</label>`).join("")}</div>
<div class="swatches">${palette.map((v) => `<input type="radio" name="tone" style="--ink:${v}" value="${v}" ${v === c.color ? "checked" : ""}>`).join("")}</div>
<div class="actions">${btn("close", "", "取消")}<button class="primary">保存</button></div></form>`);
  let f = $(".identity");
  f.elements.namedItem("name").focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    let data = new FormData(f),
      name = data.get("name").trim();
    if (
      !name ||
      (isProject ? projects() : types.filter((_, i) => i !== index)).includes(
        name,
      )
    )
      return toast("请填写不重复的名称");
    let obj = { name, icon: data.get("symbol"), color: data.get("tone") };
    if (isProject) {
      config.projects.push(name);
      config.meta.push({
        ...obj,
        description: data.get("description"),
        priority: +data.get("priority"),
      });
    } else config.categories[index ?? types.length] = obj;
    await save(config);
    modal.close();
    if (isProject) {
      let sel = $(".taskProps select[name=project]");
      sel.innerHTML = options(projects(), name, "未选择", false);
      sel.onchange();
      dirty = true;
    } else {
      setupCategories();
      render();
    }
  };
}
function timeline(x) {
  return `<div class="line">${btn("track", "plus", "添加跟进")}</div><div id="composer"></div><div class="timeline">${[
    ...x.events,
  ]
    .sort((a, b) =>
      (b.date + (b.time || "")).localeCompare(a.date + (a.time || "")),
    )
    .map(
      (e) =>
        `<div class="moment"><small>${esc(e.date)} ${esc(e.time)} · ${esc(states[e.s])}</small><div class="prose">${md.render(e.text)}</div></div>`,
    )
    .join("")}</div>`;
}
function subtasks(x) {
  return (
    x.tasks
      .map(
        (t, i) =>
          `<div class="line record" id="sub${i}">${compact("toggle:" + i, t.done ? "square-check" : "square", "完成")}<span tabindex="0" data-act="subedit:${i}" class="${t.done ? "done" : ""}">${esc(t.text)}</span><small data-act="subedit:${i}" class="push">${pri[t.p ?? 1]} · ${stamp(t.due) || "无期限"}</small>${compact("subdel:" + i, "trash-2", "删除")}</div>`,
      )
      .join("") +
    `<div class="line"><input id="newTask" placeholder="输入子任务，回车添加">${btn("sub", "plus", "添加")}</div>`
  );
}
async function taskAction(a, i, x) {
  if (a === "categoryNew" || a === "categoryEdit")
    return identity(false, a === "categoryNew" ? undefined : i);
  if (a === "projectNew") return identity(true);
  if (a === "category") {
    category = i;
    setupCategories();
    return go(7);
  }
  if (a === "track") {
    $("#composer").innerHTML =
      `<textarea id="note" placeholder="进展、结论与下一步"></textarea><div class="line"><input id="when" type="datetime-local" value="${minute()}">${btn("append", "check", "保存跟进")}</div>`;
    icons();
    $("#note").focus();
    return;
  }
  let t = x.tasks[i];
  if (a === "subdel") {
    if (!confirm("删除该子任务？")) return;
    x.tasks.splice(i, 1);
    x.events.unshift(event("删除子任务：" + t.text, x.s));
    await save(x);
    readItem(x);
    return;
  }
  const row = $("#sub" + i),
    title = row.querySelector("span"),
    meta = row.querySelector("small");
  row.classList.add("editingSub");
  const text = document.createElement("textarea");
  text.rows = 1;
  text.value = t.text;
  text.setAttribute("aria-label", "子任务标题");
  title.replaceWith(text);
  const attrs = document.createElement("div");
  attrs.className = "subAttrs";
  attrs.innerHTML = `<select aria-label="子任务优先级">${options(pri, t.p ?? 1)}</select><input aria-label="子任务到期时间" type="datetime-local" value="${dt(t.due)}">`;
  meta.replaceWith(attrs);
  const [priority, due] = attrs.children;
  const resize = () => {
    text.style.height = "auto";
    text.style.height = text.scrollHeight + 4 + "px";
  };
  resize();
  text.focus();
  const markChange = () => {
    dirty = true;
    resize();
  };
  text.oninput = priority.onchange = due.onchange = markChange;
  row.finish = async (cancel = false) => {
    if (busy) return false;
    const y = structuredClone(get(x.id)),
      item = y.tasks[i];
    const value = text.value.trim();
    if (!cancel && !value) {
      toast("子任务标题不能为空");
      text.focus();
      return false;
    }
    if (
      !cancel &&
      (value !== item.text ||
        +priority.value !== (item.p ?? 1) ||
        due.value !== dt(item.due))
    ) {
      Object.assign(item, { text: value, p: +priority.value, due: due.value });
      y.events.unshift(event("更新子任务：" + value, y.s));
      busy = true;
      try {
        await save(y);
      } catch (err) {
        toast("子任务保存失败：" + err.message);
        return false;
      } finally {
        busy = false;
      }
      title.textContent = value;
      meta.textContent = pri[item.p] + " · " + (stamp(item.due) || "无期限");
      if (row.isConnected)
        $(".history").innerHTML = "<h3>跟进时间线</h3>" + timeline(y);
    }
    text.replaceWith(title);
    attrs.replaceWith(meta);
    row.classList.remove("editingSub");
    row.onkeydown = null;
    dirty = !!(
      taskWriter ||
      $(".inlineSave:not([hidden])") ||
      $("#note")?.value ||
      $("#newTask")?.value
    );
    return true;
  };
  row.onkeydown = (e) => {
    if (
      !e.isComposing &&
      (e.key === "Escape" ||
        (e.key === "Enter" && e.target === text && !e.shiftKey))
    ) {
      e.preventDefault();
      row.finish(e.key === "Escape");
    }
  };
}
async function traverse(entry) {
  if (entry.isFile) {
    let file = await new Promise((ok, fail) => entry.file(ok, fail));
    return [{ file, name: entry.fullPath.slice(1) }];
  }
  let reader = entry.createReader(),
    out = [];
  while (true) {
    let chunk = await new Promise((ok, fail) => reader.readEntries(ok, fail));
    if (!chunk.length) return out;
    for (let child of chunk) out.push(...(await traverse(child)));
  }
}
async function ingest(files, inline = false, entries = []) {
  const x = structuredClone(get(selected));
  if (!x || busy) return;
  if (!x.dirs?.length) {
    folderAction("dirPrompt");
    return toast("请先关联一个已有目录");
  }
  busy = true;
  let count = 0;
  try {
    let group = id();
    let batch = entries.length
      ? (await Promise.all(entries.map(traverse))).flat()
      : files.map((file) => ({
          file,
          name: file.webkitRelativePath || file.name,
        }));
    for (let { file, name } of batch) {
      toast("正在导入 " + name);
      const dir = x.dirs[0];
      const result = await (
        await api("/api/files?" + new URLSearchParams({ dir, name }), file)
      ).json();
      let key = result.key;
      name = result.name;
      x.files.push({ key, name, dir, batch: group, type: file.type });
      count++;
      if (inline && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
        if (!taskWriter) $("#live").click();
        taskWriter.editor
          .chain()
          .focus()
          .setImage({ src: "/files/" + key, alt: "图片" })
          .run();
      }
    }
  } finally {
    try {
      if (count) {
        x.events.unshift(
          event("导入附件 " + count + " 个", x.s, day(), "file"),
        );
        await save(x);

        if (!dirty) readItem(x);
        else {
          let insert = $("#preview");
          for (let i = x.files.length - count; i < x.files.length; i++)
            insert.insertAdjacentHTML(
              "beforebegin",
              btn("file:" + i, "file", x.files[i].name),
            );
          icons();
        }
      }
      if (count) toast("附件已导入");
    } finally {
      busy = false;
    }
  }
}
document.ondrop = async (e) => {
  e.preventDefault();
  if (!e.dataTransfer.files.length || modal.open || !$(".reader #panel"))
    return;

  let entries = Array.from(e.dataTransfer.items, (t) =>
    t.webkitGetAsEntry?.(),
  ).filter(Boolean);
  await ingest(
    [...e.dataTransfer.files],
    !!e.target.closest(".taskProps"),
    entries,
  );
};
document.onpaste = (e) => {
  if (!modal.open && $(".drop") && e.clipboardData.files.length) {
    e.preventDefault();
    ingest([...e.clipboardData.files], !!e.target.closest(".taskProps"));
  }
};
function folders(x) {
  return `<div id="folders"><div class="line"><strong>关联目录</strong>${btn("dirPrompt", "folder-plus", "添加目录")}</div>${(x.dirs || []).map((path, i) => `<div class="line"><small>${i ? "目录 " + (i + 1) : "附件保存位置"}</small><span>${esc(path)}</span>${btn("dirOpen:" + i, "code-xml", "VS Code", "用 VS Code 打开")}${compact("dirCopy:" + i, "copy", "复制路径")}${i ? compact("dirUp:" + i, "arrow-up", "上移") : ""}${compact("dirRemove:" + i, "unlink", "解除关联")}</div>`).join("")}</div>`;
}
async function folderAction(a, i) {
  let x = structuredClone(get(selected));
  let dirs = (x.dirs ??= []);
  if (a === "dirPrompt") {
    show(
      `<form class="manage"><div class="line"><h2>关联目录</h2><span class="push"></span>${compact("close", "x", "关闭")}</div><div class="line"><input required id="dirInput" placeholder="输入已有目录路径，如 ~/Documents/排查">${btn("dirChoose", "folder-open", "选择目录")}</div><div class="actions">${btn("close", "", "取消")}<button class="primary">确认关联</button></div></form>`,
    );
    modal.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      if (!busy) await folderAction("dirAdd");
    };
    $("#dirInput").focus();
    return;
  }
  if (a === "dirChoose") {
    const el = $("#dirInput"),
      button = modal.querySelector('[data-act="dirChoose"]');
    button.disabled = true;
    try {
      const path = await (
        await api("/api/folder", JSON.stringify({ Action: "choose" }))
      ).text();
      if (path) el.value = path;
    } finally {
      button.disabled = false;
    }
    return;
  }
  if (a === "dirCopy") {
    await navigator.clipboard.writeText(dirs[i]);
    return toast("已复制");
  }
  if (a === "dirOpen") {
    await api("/api/folder", JSON.stringify({ Action: "open", Path: dirs[i] }));
    return;
  }
  if (a === "dirAdd") {
    let path = await (
      await api(
        "/api/folder",
        JSON.stringify({ Path: $("#dirInput").value.trim() }),
      )
    ).text();
    if (dirs.includes(path)) return toast("目录已关联");
    dirs.push(path);
  } else if (a === "dirUp" && i > 0) {
    [dirs[i - 1], dirs[i]] = [dirs[i], dirs[i - 1]];
  } else if (a === "dirRemove") {
    dirs.splice(i, 1);
  } else return;
  await save(x);
  if (a === "dirAdd") modal.close();
  $("#folders").outerHTML = folders(x);
  icons();
}
