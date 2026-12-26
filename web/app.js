const $ = (s) => document.querySelector(s),
  modal = $("dialog"),
  id = () => crypto.randomUUID(),
  esc = (x) =>
    String(x ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
  icon = (n) => `<i data-lucide="${n}"></i>`,
  icons = () => lucide.createIcons(),
  btn = (a, i, t = "", tip = t) =>
    `<button type="button" data-act="${esc(a)}" title="${esc(tip)}">${i ? icon(i) : ""}${esc(t)}</button>`;
const day = (d = new Date(), n = 0) => {
  let t = new Date(d);
  t.setDate(t.getDate() + n);
  return new Date(+t - t.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const today = day(),
  types = ["开发", "问题", "调研", "其他"],
  states = ["待处理", "进行中", "等待中", "已完成"],
  pri = ["高", "中", "低"],
  projectNames = ["Agent 核心", "兼容性适配", "CI/CD", "技术调研"],
  nav = [
    "工作看板",
    "今日工作",
    "问题分析",
    "开发任务",
    "知识库",
    "其他任务",
    "归档",
    "调研任务",
    "设置",
    "回收站",
    "工作报告",
  ],
  sym = [
    "columns-3",
    "sun",
    "ticket",
    "code-xml",
    "book-open",
    "list-checks",
    "archive",
  ];
let db = [],
  demo =
    localStorage.space === "personal"
      ? false
      : localStorage.space?.startsWith("ws-")
        ? localStorage.space
        : true,
  page = 0,
  project = "",
  q = "",
  list = false,
  filter = "",
  priority = "",
  toastTimer,
  busy = false;
function toast(t) {
  let el = modal.open ? $("dialog output") : $("body > output");
  el.hidden = false;
  el.textContent = t;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4000);
}
async function api(url, body) {
  let res = await fetch(
    url,
    body === undefined
      ? {}
      : { method: "POST", headers: { "X-Stacklog": "1" }, body },
  );
  if (!res.ok) throw Error(await res.text());
  return res;
}
function completionTime(x) {
  if (config.done == null || x.s !== config.done) return "";
  if (x.completedAt != null) return x.completedAt;
  const last = x.events.find((e) => e.kind === "state");
  return last?.s === x.s && last.date && last.time
    ? last.date + "T" + last.time.slice(0, 5)
    : "";
}
async function save(data) {
  let old = db.find((x) => x.ID === data.id);
  if (config?.done != null && data.s != null && old?.Data.s !== data.s) {
    data = { ...data, completedAt: data.s === config.done ? minute() : "" };
  }
  let row = { ID: data.id, Version: old?.Version || 0, Data: data };
  await api("/api/items", JSON.stringify(row));
  row.Version++;
  db = [row, ...db.filter((x) => x.ID !== data.id)];
}
function items(includeDeleted = false) {
  return db
    .map((x) => x.Data)
    .filter(
      (x) =>
        x.demo === demo &&
        !x.report &&
        !x.config &&
        (includeDeleted || !x.deleted),
    );
}
function get(k) {
  return items().find((x) => x.id === k);
}
const event = (text, s, date = day(), kind = "note") => ({
  text,
  s,
  date: date.slice(0, 10),
  time: date.slice(11, 16) || minute().slice(11),
  kind,
});
function fresh(s = 0) {
  return {
    id: id(),
    demo,
    title: "",
    type:
      { 7: category, 2: 1, 3: 0, 4: 2, 5: 3 }[page] ??
      (filter ? +filter : (config?.kind ?? 0)),
    s,
    p: priority ? +priority : (config?.priority ?? 1),
    project,
    due: "",
    notes: "",
    next: "",
    tasks: [],
    events: [],
    files: [],
    fields: {},
    links: [],
  };
}
async function seed() {
  if (items(true).length || demo !== true) return;
  const examples = [
    [
      0,
      1,
      "排查 Linux 主机 Agent 离线问题",
      "心跳间歇性中断，需对比现场日志。",
      0,
      0,
      0,
    ],
    [
      0,
      0,
      "新增 arm64 构建流水线",
      "",
      1,
      2,
      2,
      "整理构建参数|接入构建节点|验证产物",
    ],
    [0, 2, "调研 eBPF 事件采集方案", "评估不同内核版本的兼容范围。", 2, 3, 4],
    [
      1,
      0,
      "优化 Agent 启动性能",
      "",
      0,
      0,
      1,
      "采集启动基线|拆分模块初始化|回归测试",
    ],
    [
      1,
      1,
      "Windows Server 2016 安装失败",
      "安装程序在服务注册阶段退出。",
      0,
      1,
      0,
    ],
    [
      1,
      0,
      "适配麒麟 V10 SP3",
      "",
      1,
      1,
      3,
      "准备测试环境|验证安装与升级|整理测试报告",
    ],
    [2, 1, "资源池升级后策略未生效", "等待现场补充配置和运行日志。", 1, 0, 1],
    [2, 2, "评估日志压缩方案", "等待提供大流量场景的样本。", 2, 3, 5],
    [3, 0, "修复日志轮转异常", "", 1, 0, -1, "定位文件句柄问题|完成回归验证"],
    [3, 3, "整理本周版本发布清单", "已同步构建产物与变更记录。", 2, 2, -2],
    [3, 1, "处理主机状态上报延迟", "现场确认恢复正常。", 1, 0, -2],
  ];
  for (let [
    i,
    [s, type, title, notes, p, j, n, checks],
  ] of examples.entries()) {
    let x = {
      ...fresh(s),
      id: `demo-${i}`,
      num: 128 - i,
      type,
      title,
      notes,
      p,
      project: projectNames[j],
      due: day(today, n),
      tasks:
        checks?.split("|").map((text, k) => ({
          text,
          done: s === 3 || (s === 1 && k === 0),
        })) || [],
      events: [event("创建记录", 0, day(today, -4), "state")],
    };
    if (s)
      x.events.unshift(
        event(notes || x.tasks[0].text, s, day(today, -1)),
        event(states[s], s, day(today, -1), "state"),
      );
    if (type === 1)
      x.fields = {
        工单号: `DEMO-${128 - i}`,
        "主机 ID": `host-demo-${i}`,
        资源池: "测试池 A",
      };
    await save(x);
  }
}
const badge = (x) => tagHtml(config.categories[x.type]);
const number = (x) =>
  `${["DEV", "TKT", "RES", "TSK"][x.type] || "TASK"}-${x.num}`;
function options(arr, v, empty = "", valueIndex = true) {
  return (
    (empty ? `<option value="">${empty}</option>` : "") +
    arr
      .map((t, i) => {
        let key = valueIndex ? i : t;
        return `<option value="${esc(key)}" ${String(key) === String(v) ? "selected" : ""}>${esc(t)}</option>`;
      })
      .join("")
  );
}
let facets = {};
function tone(s) {
  return s === config.done
    ? "#13775d"
    : ["#626f86", "#3058cc", "#a35c09", "#8242ae"][s] ||
        `hsl(${(s * 137) % 360} 56% 39%)`;
}
function matchesFacets(x) {
  const { state, level, label, when } = facets;
  const date = x.due?.slice(0, 10);
  return (
    (!state || +state === x.s) &&
    (!level || +level === x.p) &&
    (!label || x.tags?.includes(label)) &&
    (!when ||
      (when === "late" &&
        date &&
        x.s !== config.done &&
        (x.due.length === 10 ? date < day() : x.due < minute())) ||
      (when === "today" && date === day()) ||
      (when === "week" && date >= day() && date < day(new Date(), 7)) ||
      (when === "none" && !date))
  );
}
function filters() {
  const select = (key, title, entries) =>
    `<select aria-label="${title}" data-facet="${key}"><option value="">${title}</option>${entries.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === facets[key] ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  return `<div class="facets">${select(
    "state",
    page === 7 && !showDone ? "未完成状态" : "全部状态",
    config.order.map((n) => [n, states[n]]),
  )}${select(
    "level",
    "优先级",
    pri.map((p, n) => [n, "优先级：" + p]),
  )}${select(
    "label",
    "全部标签",
    config.tags.map((t) => [t.id, t.name]),
  )}${select("when", "到期时间", [
    ["late", "已逾期"],
    ["today", "今天"],
    ["week", "未来七天"],
    ["none", "未安排"],
  ])}${page === 7 && config.done != null ? btn("showDone", showDone ? "eye-off" : "eye", showDone ? "隐藏已完成" : "显示已完成") : ""}${btn("clearFilters", "rotate-ccw", "重置")}</div>`;
}
function visible() {
  return items()
    .filter(
      (x) =>
        (page !== 7 || showDone || x.s !== config.done) &&
        matchesFacets(x) &&
        !!x.archived === (page === 6) &&
        (!project || x.project === project) &&
        (!tagFilter || x.tags?.includes(tagFilter)) &&
        (!filter || x.type == filter) &&
        (!priority || x.p == priority) &&
        (page === 1
          ? x.s !== config.done &&
            (x.s === 1 || (x.due && x.due.slice(0, 10) <= day()))
          : page === 7
            ? x.type === category
            : [2, 3, 4, 5].includes(page)
              ? x.type === [1, 0, 2, 3][page - 2]
              : true) &&
        [
          number(x),
          x.title,
          x.project,
          x.notes,
          x.next,
          ...Object.values(x.fields),
          ...x.files.map((f) => f.name),
          ...x.tasks.map((t) => t.text),
          ...x.events.map((e) => e.text),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) => (b.rank || 0) - (a.rank || 0));
}
const fields = [
  [
    "需求与验收条件",
    "设计 / PR",
    "CI/CD 流水线",
    "构建号",
    "验证环境与结果",
    "发布记录",
  ],
  [
    "工单号",
    "主机 ID",
    "账号",
    "资源池",
    "操作系统",
    "架构",
    "Agent 版本",
    "根因与处置",
  ],
  ["资料链接", "实验条件", "结论与适用范围", "复核日期"],
  [],
];
function show(html) {
  modal.innerHTML = html + "<output hidden></output>";
  if (!modal.open) modal.showModal();
  icons();
}
function input(k, t, v = "", type = "text") {
  return `<label>${t}<input type="${type}" name="${esc(k)}" value="${esc(v)}"></label>`;
}
let config,
  selected = "",
  folder = "",
  path = "",
  paths = [],
  root = "",
  dirty = false,
  docRev = "",
  activeFile = 0,
  offset = 0;
const md = markdownit({ html: false, breaks: true });
const docs = async (action, path = "", text = "", rev = "") =>
  (
    await api(
      "/api/docs",
      JSON.stringify({
        Space: spaceKey(),
        Action: action,
        Path: path,
        Text: text,
        Rev: rev,
      }),
    )
  ).json();
const projects = () => [
  ...new Set([
    ...config.projects,
    ...items()
      .map((x) => x.project)
      .filter(Boolean),
  ]),
];
const status = (x) =>
  `<select aria-label="工作状态" class="status" style="--tone:${tone(x.s)}" data-status="${x.id}">${config.order.map((i) => `<option value="${i}" ${i === x.s ? "selected" : ""}>${esc(states[i])}</option>`).join("")}</select>`;
async function refreshPaths() {
  ({ root, paths, reports } = await docs("list"));
}
const spaceKey = () =>
  typeof demo === "string" ? demo : demo ? "demo" : "personal";
const spaceName = () =>
  typeof demo === "string" ? config.name : demo ? "示例工作区" : "个人工作区";
function spaceMenu() {
  const spaces = [
    ["personal", "个人工作区"],
    ["demo", "示例工作区"],
    ...db
      .filter((r) => r.Data.config && typeof r.Data.demo === "string")
      .map((r) => [r.Data.demo, r.Data.name]),
  ];
  show(
    `<form class="manage"><div class="line"><h2>工作区</h2><span class="push"></span>${compact("close", "x", "关闭")}</div>${spaces.map(([key, name]) => btn("switch:" + key, key === spaceKey() ? "check" : "panels-top-left", name)).join("")}<div class="line"><input name="workspace" required maxlength="40" placeholder="新工作区名称"><button class="primary">创建并进入</button></div></form>`,
  );
  modal.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    let name = e.target.elements.workspace.value.trim();
    if (!name || spaces.some((z) => z[1] === name))
      return toast("请使用不重复的工作区名称");
    await switchSpace("ws-" + id(), name);
  };
}
async function switchSpace(key, name) {
  demo = key === "personal" ? false : key === "demo" ? true : key;
  category = 0;
  await init(name);
  localStorage.space = key;
  modal.close();
  go(0);
}
async function init(name) {
  await seed();
  let key = "settings-" + demo;
  config = structuredClone(
    db.find((x) => x.ID === key)?.Data || {
      id: key,
      demo,
      config: true,
      name,
      projects: demo === true ? [...projectNames] : [],
      states: ["待处理", "进行中", "等待中", "已完成"],
      order: [0, 1, 2, 3],
    },
  );
  states.splice(0, states.length, ...config.states);
  if (config.done === undefined)
    config.done = config.order.includes(3) ? 3 : null;
  config.tags ??= [];
  setupCategories();
  prefs = await (await api("/api/settings")).json();
  await refreshPaths();
  if (!config.migrated) {
    for (let { Data: x } of db.filter((r) => r.Data.demo === demo)) {
      let p = x.report ? "工作报告/" + x.id + ".md" : "";
      if (p && !paths.includes(p))
        await docs(
          "write",
          p,
          x.report
            ? x.text
            : `# ${x.title}\n\n${x.notes}\n\n${Object.entries(x.fields)
                .map(([k, v]) => `- ${k}：${v}`)
                .join("\n")}`,
        );
    }
    config.migrated = true;
    await save(config);
    await refreshPaths();
  }
}
async function changeState(x, s, rank = Date.now()) {
  if (x.s === s) {
    if (x.rank !== rank) await save({ ...x, rank });
    return;
  }
  await save({
    ...x,
    s,
    rank,
    events: [
      event(states[x.s] + " → " + states[s], s, day(), "state"),
      ...x.events,
    ],
  });
}

let taskWriter;
function render() {
  taskWriter?.editor.destroy();
  taskWriter = null;
  writer?.editor.destroy();
  writer = null;
  dismiss();
  $("aside").innerHTML =
    `<div class="brand">${icon("layers")}Stacklog</div><button class="space" data-act="space">${icon("panels-top-left")}${esc(spaceName())}${icon("chevrons-up-down")}</button>
${sidebar()}<div class="bottom">${btn("page:6", "archive", "归档")}${btn("page:9", "trash-2", "回收站")}${btn("page:8", "settings", "设置")}</div>`;
  document
    .querySelector(
      `[data-act="${page === 7 ? "category:" + category : "page:" + page}"]`,
    )
    .classList.add("active");
  $("header").innerHTML =
    `${btn("menu", "panel-left", "", "导航")}<span>${esc(spaceName())}</span>${icon("chevron-right")}<strong>${esc(project || nav[page])}</strong><div class="push"></div>${btn("report", "file-chart-column", "生成报告")}`;
  if (page === 9) {
    const rows = items(true)
      .filter((t) => t.deleted)
      .sort((a, b) => b.deleted.localeCompare(a.deleted));
    $("section").innerHTML =
      `<h1>回收站</h1>${rows.map((t) => `<div class="line todo">${badge(t)}<strong>${esc(t.title)}</strong><small class="push">${stamp(t.deleted)}</small>${btn("restore:" + t.id, "undo-2", "恢复")}</div>`).join("") || "<p>回收站为空</p>"}`;
    icons();
    return;
  }
  if (page === 8) {
    icons();
    return settingsPage();
  }
  if (page === 4 || page === 10) return library();
  if (page !== 0) return workspace();
  $("section").innerHTML =
    `<div class="line title"><h1>${esc(project || nav[page])}</h1><small id="count"></small><div class="push"></div>${list ? "" : btn("addCol", "columns-3", "添加列")}${btn("new:" + config.order[0], "plus", "新建任务")}</div>
<div class="tools"><div class="segment">${btn("board", "columns-3", "看板")}${btn("list", "list", "列表")}</div>
<div class="push"></div><div class="search">${icon("search")}<input id="query" placeholder="搜索任务、主机 ID..." value="${esc(q)}"></div>
${[2, 3, 4].includes(page) ? "" : `<select id="type">${options(types, filter, "全部类型")}</select>`}<select id="tagFilter"><option value="">全部标签</option>${config.tags.map((t) => `<option value="${t.id}" ${t.id === tagFilter ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select><select id="priority">${options(
      pri.map((t) => "优先级：" + t),
      priority,
      "优先级",
    )}</select></div><div id="view"></div>`;
  $(".segment").children[+list].classList.add("chosen");
  $("#query").oninput = (e) => {
    q = e.target.value;
    board();
  };
  if ($("#type"))
    $("#type").onchange = (e) => {
      filter = e.target.value;
      board();
    };
  $("#tagFilter").onchange = (e) => {
    tagFilter = e.target.value;
    board();
  };
  $("#priority").onchange = (e) => {
    priority = e.target.value;
    board();
  };
  board();
}

function workspace() {
  taskWriter?.editor.destroy();
  taskWriter = null;
  let rows = visible();
  if (page === 5 && !selected) return todos(rows);
  let x = rows.find((y) => y.id === selected) || rows[0];
  if (page === 5 && !x) {
    selected = "";
    return todos(rows);
  }
  selected = x?.id || "";
  $("section").innerHTML =
    `<div class="line title">${page === 5 ? btn("page:5", "arrow-left", "", "返回清单") : ""}<h1>${esc(nav[page])}</h1><small>${rows.length}</small><span class="push"></span>${page === 6 ? "" : btn("new:" + config.order[0], "plus", page === 2 ? "新建问题" : "新建任务")}</div>
${filters()}<div class="split"><div class="rail"><input id="search" placeholder="搜索标题、编号或现场信息" value="${esc(q)}">${rows.map((y) => `<button style="--tone:${tone(y.s)}" class="row ${y.s === config.done ? "finished" : ""} ${x === y ? "selected" : ""}" data-act="select:${y.id}"><small>${number(y)} · <span class="phase">${esc(states[y.s])}</span></small><strong>${esc(y.title)}</strong><small>${tagsOf(y).map(tagHtml).join("")} ${stamp(y.due)}</small></button>`).join("") || "<p>暂无匹配条目</p>"}</div><div class="reader"></div></div>`;
  for (let el of document.querySelectorAll("[data-facet]"))
    el.onchange = () => {
      if (!leave()) {
        el.value = facets[el.dataset.facet] || "";
        return;
      }
      facets[el.dataset.facet] = el.value;
      if (el.dataset.facet === "state" && el.value === String(config.done))
        showDone = true;
      workspace();
    };
  $("#search").oninput = (e) => {
    if (!leave()) return;
    q = e.target.value;
    workspace();
    $("#search").focus();
  };
  if (x) readItem(x);
  else $(".reader").innerHTML = "<p>没有匹配的任务</p>";
  icons();
}
function todos(rows) {
  rows.sort(
    (a, b) =>
      Number(a.s === config.done) - Number(b.s === config.done) ||
      (a.due || "z").localeCompare(b.due || "z"),
  );
  $("section").innerHTML =
    `<div class="line title"><h1>其他任务</h1><small>${rows.length}</small><span class="push"></span>${btn("new:" + config.order[0], "plus", "新建任务")}</div>
<form class="line todo"><input required name="title" placeholder="快速添加待办"><input type="date" name="due"><button class="primary">添加</button></form>
${rows.map((x) => `<div class="line todo">${config.done !== null && config.order.length > 1 ? btn("finish:" + x.id, x.s === config.done ? "square-check" : "square", "", "切换完成状态") : ""}<button class="taskName ${x.s === config.done ? "done" : ""}" data-act="open:${x.id}">${esc(x.title)}</button><small>${esc(x.due)}</small>${status(x)}</div>`).join("")}`;
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    let d = new FormData(e.target),
      title = d.get("title").trim();
    if (!title) return;
    let s = config.order.find((n) => n !== config.done) ?? config.order[0];
    await save({
      ...fresh(s),
      title,
      due: d.get("due"),
      rank: Date.now(),
      num: Math.max(0, ...items(true).map((x) => x.num)) + 1,
      events: [event("创建记录", s, day(), "state")],
    });
    render();
  };
  icons();
}
function readItem(x, previewIndex = 0, previewOffset = 0) {
  taskWriter?.editor.destroy();
  taskWriter = null;
  const linked = items().filter(
    (y) => x.links.includes(y.id) || y.links.includes(x.id),
  );
  $(".reader").innerHTML = `${taskProperties(x)}<div id="panel">
<div class="task-column">
<div class="children"><h3>子任务 <small>${x.tasks.filter((t) => t.done).length}/${x.tasks.length}</small></h3>${subtasks(x)}</div>
<div class="materials"><h3>日志与附件 <small>${x.files.length}</small></h3><div class="drop">拖入日志或粘贴截图 ${btn("pick", "paperclip", "文件")}${btn("folder", "folder", "目录")}<input hidden multiple type="file" id="pick"><input hidden type="file" webkitdirectory id="folder"></div>
${x.files.map((f, i) => `<div class="line attachment">${btn("file:" + i, "file", f.name)}<a title="下载" href="/files/${f.key}" download="${esc(f.name)}">${icon("download")}</a>${compact("deleteFile:" + i, "trash-2", "删除附件")}</div>`).join("")}<div id="preview"></div></div>
</div>
<div class="task-column">
<div class="related"><h3>关联条目 <small>${linked.length}</small>${compact("linkTasks", "link", "修改关联")}</h3><div hidden class="links">${items()
    .filter((y) => y.id !== x.id)
    .map(
      (y) =>
        `<label><input type="checkbox" value="${y.id}" ${x.links.includes(y.id) ? "checked" : ""}>${esc(y.title)}</label>`,
    )
    .join(
      "",
    )}</div>${linked.map((y) => btn("open:" + y.id, "link", y.title)).join("") || "<p>暂无关联条目</p>"}
</div>
<div class="history"><h3>跟进时间线</h3>${timeline(x)}</div>
</div>
</div>`;
  bindTask(x);
  for (let k of ["pick", "folder"])
    $("#" + k).onchange = (e) => upload([...e.target.files]);
  if (x.files.length) preview(previewIndex, previewOffset);
  for (const el of document.querySelectorAll(".record span[data-act]"))
    el.onkeydown = (e) => {
      if (e.key === "Enter") el.click();
    };
  $("#newTask").onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) $('[data-act="sub"]').click();
  };
  icons();
}
function percentText(x) {
  return [
    x.progress != null ? `进度 ${x.progress}%` : "",
    x.effort != null ? `投入 ${x.effort}%` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function percentages(x) {
  return `<div class="metrics">${[
    ["progress", "进度"],
    ["effort", "投入"],
  ]
    .map(
      ([key, name]) =>
        `<label>${name}<span class="percentBox"><input aria-label="${name}" type="number" name="${key}" min="0" max="100" placeholder="—" value="${x[key] ?? ""}">%</span></label>`,
    )
    .join("")}</div>`;
}

function startTask(x) {
  if (x.num) {
    openItem(x);
    $(".taskTitle")?.focus();
    return;
  }
  const host = document.createElement("div");
  host.className = "quickCreate";
  $("section").prepend(host);
  inlineName(
    host,
    x.title,
    "输入任务标题",
    async (title) => {
      const y = {
        ...x,
        title,
        num: Math.max(0, ...items(true).map((t) => t.num)) + 1,
        rank: Date.now(),
        events: [event("创建记录", x.s, day(), "state")],
      };
      await save(y);
      openItem(y);
    },
    () => host.remove(),
  );
}
function formatButtons() {
  let tools = [
    ["toggleHeading", "heading-2", "标题"],
    ["toggleBold", "bold", "加粗"],
    ["toggleItalic", "italic", "斜体"],
    ["toggleBulletList", "list", "列表"],
    ["toggleOrderedList", "list-ordered", "编号"],
    ["toggleBlockquote", "quote", "引用"],
    ["toggleCodeBlock", "code", "代码块"],
    ["insertImage", "image", "插入图片"],
    ["undo", "undo", "撤销"],
    ["redo", "redo", "重做"],
  ];
  return tools
    .map(
      ([key, i, t]) =>
        `<button type="button" data-tool="${key}" title="${t}" aria-label="${t}">${icon(i)}</button>`,
    )
    .join("");
}
function taskProperties(x) {
  return `<div class="line inlineSave" hidden>${btn("revert", "", "撤销修改")}<button class="primary" type="button" data-act="commitTask">保存修改</button></div><form class="taskProps">
<div class="line taskActions"><small>${number(x)}</small><input class="taskTitle" name="title" aria-label="任务标题" value="${esc(x.title)}" required>${btn("archive", "archive", x.archived ? "恢复" : "归档")}${compact("trash:" + x.id, "trash-2", "删除任务")}</div>
<div class="attributes">
<label title="任务类型">${icon("layers")}<select aria-label="任务类型" name="type">${options(types, x.type)}</select></label>
<label title="优先级">${icon("flag")}<select name="p" aria-label="优先级">${options(
    pri.map((p) => "优先级：" + p),
    x.p,
  )}</select></label>
<label title="任务状态">${status(x)}</label>
<div class="schedule">${input("due", "到期时间", dt(x.due), "datetime-local")}${percentages(x)}${config.done != null && x.s === config.done ? input("completedAt", "完成时间", completionTime(x), "datetime-local") : ""}</div></div>
<div class="line taskTags">${compact("tags:" + x.id, "tags", "编辑标签")}${tagsOf(x).map(tagHtml).join("")}</div>
<div class="taskBody"><button type="button" id="editDescription" title="编辑描述" aria-label="编辑描述">${icon("pencil")}</button><div class="formatbar taskTools" hidden><button type="button" data-tool="source" aria-pressed="false">Markdown</button>${formatButtons()}<input hidden type="file" id="attachments" multiple accept="image/*"></div>
<div id="live" class="prose" tabindex="0" aria-label="任务描述">${md.render(x.notes || "") || "<small>添加任务描述…</small>"}</div><textarea hidden name="notes" aria-label="Markdown 源码"></textarea></div>
</form>
${folders(x)}`;
}
function bindTask(x) {
  const form = $(".taskProps"),
    f = form.elements;
  function changed() {
    dirty = true;
    $(".inlineSave").hidden = false;
  }
  form.oninput = (e) => {
    if (!e.target.dataset.status && !e.target.closest(".taskBody")) changed();
  };
  form.onchange = (e) => {
    if (!e.target.dataset.status && !e.target.closest(".taskBody")) changed();
  };
  $(".links").onchange = changed;
  $("#attachments").onchange = (e) => ingest([...e.target.files], true);
  form.onkeydown = (e) => {
    if (
      !e.isComposing &&
      e.key === "Enter" &&
      (e.target.matches("input") || e.metaKey || e.ctrlKey)
    ) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  const live = $("#live");
  f.notes.value = x.notes || "";
  $("#editDescription").onclick = editDescription;
  live.onclick = (e) => {
    if (!e.target.closest("a")) editDescription();
  };
  live.onkeydown = (e) => {
    if (e.target === live && e.key === "Enter") {
      e.preventDefault();
      editDescription();
    }
  };
  function editDescription() {
    if (taskWriter) return;
    $("#editDescription").hidden = true;
    live.replaceChildren();
    live.removeAttribute("tabindex");
    $(".taskTools").hidden = false;
    taskWriter = mountWriter(
      live,
      f.notes,
      (src) => src,
      null,
      () => {
        dirty = true;
      },
    );
    const editor = taskWriter.editor;
    editor.view.dom.setAttribute("aria-label", "任务描述");
    const formats = $(".taskTools");
    f.notes.oninput = () => {
      dirty = true;
    };
    formats.onmousedown = (e) => {
      if (e.target.closest("button")) e.preventDefault();
    };
    formats.onclick = (e) => {
      let cmd = e.target.closest("[data-tool]")?.dataset.tool;
      if (cmd === "source") {
        const source = f.notes.hidden;
        if (!source)
          editor.commands.setContent(f.notes.value, {
            contentType: "markdown",
            emitUpdate: false,
          });
        live.hidden = source;
        f.notes.hidden = !source;
        formats
          .querySelector("[data-tool=source]")
          .setAttribute("aria-pressed", String(source));
        for (const b of formats.querySelectorAll(
          "button:not([data-tool=source])",
        ))
          b.hidden = source;
        if (source) f.notes.focus();
        else editor.commands.focus("end");
        return;
      }
      if (cmd === "insertImage") return $("#attachments").click();
      if (!cmd) return;
      editor
        .chain()
        .focus()
        [cmd](...(cmd === "toggleHeading" ? [{ level: 2 }] : []))
        .run();
    };
    editor.commands.focus("end");
  }
  form.finishDescription = async () => {
    if (!taskWriter) return true;
    if (busy) return false;
    const y = structuredClone(get(x.id));
    const notes = f.notes.value;
    if (notes !== (y.notes || "")) {
      y.notes = notes;
      y.events.unshift(event("更新任务描述", y.s, day(), "edit"));
      busy = true;
      try {
        await save(y);
      } catch (err) {
        toast("描述保存失败：" + err.message);
        return false;
      } finally {
        busy = false;
      }
      if (!form.isConnected || notes !== f.notes.value) return false;
    }
    taskWriter.editor.destroy();
    taskWriter = null;
    $("#editDescription").hidden = false;
    f.notes.hidden = true;
    live.hidden = false;
    $(".taskTools [data-tool=source]").setAttribute("aria-pressed", "false");
    for (const b of document.querySelectorAll(".taskTools button"))
      b.hidden = false;
    live.tabIndex = 0;
    live.innerHTML = md.render(notes) || "<small>添加任务描述…</small>";
    $(".taskTools").hidden = true;
    dirty =
      !$(".inlineSave").hidden || !!($("#note")?.value || $("#newTask")?.value);
    return true;
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    let y = structuredClone(get(x.id));
    for (let k of ["title", "notes", "due"]) y[k] = f[k].value.trim();
    if (f.completedAt) y.completedAt = f.completedAt.value;
    if (!y.title) return toast("标题不能为空");
    y.links = Array.from(
      document.querySelectorAll(".links input:checked"),
      (el) => el.value,
    );
    for (let key of ["type", "p", "progress", "effort"])
      y[key] = f[key].value === "" ? null : +f[key].value;
    let statusValue = +form.querySelector(".status").value;
    if (statusValue !== y.s) {
      y.events.unshift(
        event(
          states[y.s] + " → " + states[statusValue],
          statusValue,
          day(),
          "state",
        ),
      );
      y.s = statusValue;
    }
    y.events.unshift(event("更新任务详情", y.s, day(), "edit"));
    busy = true;
    try {
      await save(y);
      dirty = false;
      if (x.type !== y.type) openItem(y);
      else workspace();
      toast("已保存");
    } finally {
      busy = false;
    }
  };
}

const upload = ingest;
let logText = "";
async function preview(i, n = 0) {
  let parent = $("#preview"),
    f = get(selected).files[i],
    image = /^image\/(png|jpeg|gif|webp)$/.test(f.type),
    size = 262144;
  activeFile = i;
  offset = n;
  let res = await fetch("/files/" + f.key, {
    headers: image ? {} : { Range: `bytes=${n}-${n + size - 1}` },
  });
  if (!res.ok) return toast("无法读取文件");
  if (image) {
    let img = new Image();
    const data = await res.arrayBuffer();
    if (activeFile !== i || !parent.isConnected) return;
    img.src = URL.createObjectURL(new Blob([data], { type: f.type }));
    img.onload = () => URL.revokeObjectURL(img.src);
    parent.replaceChildren(img);
  } else {
    let text = await res.text();
    if (activeFile !== i || offset !== n || !parent.isConnected) return;
    logText = text;
    let total = +res.headers.get("content-range")?.split("/")[1];
    parent.innerHTML = `<h3>${esc(f.name)}</h3><div class="line">${n ? btn("prev", "arrow-left", "", "上一页") : ""}第 ${1 + n / size} / ${Math.ceil(total / size) || 1} 页${total > n + size ? btn("more", "arrow-right", "", "下一页") : ""}<input id="grep" placeholder="筛选本页日志"></div><pre></pre>`;
    let paint = () => {
      let term = $("#grep").value.toLowerCase();
      $("#preview pre").textContent =
        text
          .split("\n")
          .filter((l) => l.toLowerCase().includes(term))
          .join("\n") || "无匹配内容";
    };
    $("#grep").oninput = paint;
    paint();
    icons();
  }
}

let editNext = false,
  reports = "",
  writer,
  showDone = false,
  reportDestination = "",
  expanded = new Set();
const reportBase = "工作报告/";
function physicalPath() {
  return page === 10
    ? reports + "/" + path.slice(reportBase.length)
    : root + "/" + path;
}
function library() {
  const base = page === 10 ? reportBase : "";
  if (!folder.startsWith(base)) folder = base;
  const files = paths.filter((p) => p.startsWith(reportBase) === (page === 10));
  if (!path)
    path =
      files.find(
        (p) =>
          p.startsWith(folder) &&
          !p.slice(folder.length).includes("/") &&
          /\.md$/i.test(p),
      ) || "";
  for (const p of files)
    if (p.endsWith("/") && (folder.startsWith(p) || path.startsWith(p)))
      expanded.add(p);
  $("section").innerHTML =
    `<div class="doc-layout"><nav id="docnav"></nav><div class="paper"><div class="line"><small>${esc(folder.slice(base.length) || nav[page])}</small></div><div id="document"></div></div></div>`;
  const rail = $("#docnav");
  rail.innerHTML = `<h3>${esc(nav[page])}</h3><div class="line">${compact("root", "home", "根目录")}${compact("mkdir", "folder-plus", "新建目录")}${compact("create", "file-plus", "新建文档")}${compact("reload", "refresh-cw", "刷新")}</div><input id="find" placeholder="搜索文件名"><div id="tree"></div>`;
  function tree(prefix, depth = 0) {
    return files
      .filter(
        (p) =>
          p.startsWith(prefix) &&
          p !== prefix &&
          !p.slice(prefix.length).replace(/\/$/, "").includes("/"),
      )
      .map((p) => {
        const dir = p.endsWith("/"),
          open = expanded.has(p);
        return (
          `<button style="padding-left:${6 + depth * 12}px" class="${(dir ? folder : path) === p ? "active" : ""}" data-act="doc:${paths.indexOf(p)}">${icon(dir ? (open ? "folder-open" : "folder") : "file-text")}${esc(p.slice(prefix.length).replace(/\/$|\.md$/i, ""))}</button>` +
          (dir && open ? tree(p, depth + 1) : "")
        );
      })
      .join("");
  }
  function draw(q = "") {
    $("#tree").innerHTML = q
      ? files
          .filter((p) => p.toLowerCase().includes(q))
          .map((p) =>
            btn("doc:" + paths.indexOf(p), "file", p.slice(base.length)),
          )
          .join("")
      : tree(base);
    icons();
  }
  draw();
  $("#find").oninput = (e) => draw(e.target.value.toLowerCase());

  icons();
  if (path) {
    readDoc(editNext);
    editNext = false;
  } else
    $("#document").innerHTML =
      `<h2>${esc(nav[page])}</h2><p>当前目录暂无文档</p>`;
}
async function readDoc(editing = false) {
  const panel = $("#document"),
    file = path,
    space = spaceKey(),
    doc = await docs("read", file);
  if (!panel.isConnected || file !== path) return;
  writer?.editor.destroy();
  writer = null;
  docRev = doc.rev;
  const imageURL = (rel) =>
    "/api/doc-image?" + new URLSearchParams({ space, path: rel });
  const resolve = (src) =>
    /^(\/|https?:|data:)/i.test(src)
      ? src
      : imageURL(
          file.slice(0, file.lastIndexOf("/") + 1) + src.replace(/^\.\//, ""),
        );
  panel.innerHTML = `<div class="line docTitle"><strong>${esc(file.split("/").pop())}</strong><span class="push"></span>${editing ? (prefs.Enabled ? btn("polish", "sparkles", "AI 润色") : "") + btn("discard", "", "取消") + btn("saveDoc", "save", "保存") : btn("docEdit", "pencil", "编辑")}${!editing && page === 10 ? compact("deleteReport", "trash-2", "删除报告") : ""}${compact("copy", "copy", "复制文件路径")}</div><div class="prose" id="rendered"></div>`;
  const body = $("#rendered");
  if (!editing) {
    body.innerHTML = md.render(doc.text);
    for (let img of body.querySelectorAll("img"))
      img.src = resolve(img.getAttribute("src"));
    body.ondblclick = () => readDoc(true);
  } else {
    body.insertAdjacentHTML(
      "beforebegin",
      `<textarea hidden id="markdown"></textarea><div class="formatbar">${formatButtons()}<input hidden multiple type="file" accept="image/*" id="imagePicker"></div>`,
    );
    $("#markdown").value = doc.text;
    writer = mountWriter(
      body,
      $("#markdown"),
      resolve,
      async (f) => (await api(imageURL(file), f)).text(),
      () => (dirty = true),
    );
    $(".formatbar").onclick = (e) => {
      const key = e.target.closest("button")?.dataset.tool;
      if (!key) return;
      if (key === "insertImage") return $("#imagePicker").click();
      let chain = writer.editor.chain().focus();
      chain[key](...(key === "toggleHeading" ? [{ level: 2 }] : [])).run();
    };
    $("#imagePicker").onchange = (e) => writer.insert([...e.target.files]);
    if (editing === "new") writer.editor.commands.focus("end");
  }
  icons();
}
async function openDoc(p, editing = false) {
  await refreshPaths();
  page = p.startsWith(reportBase) ? 10 : 4;
  project = "";
  path = p.endsWith("/") ? "" : p;
  folder = p.slice(0, p.lastIndexOf("/") + 1);
  document.body.classList.remove("menu");
  editNext = editing ? "new" : false;
  render();
}
async function createDoc(p, t, editing = false) {
  await docs("write", p, t);
  await openDoc(p, editing);
}

function reportMenu() {
  show(
    `<div class="manage"><div class="line"><h2>生成报告</h2><span class="push"></span>${btn("close", "x", "", "关闭")}</div><div class="line"><select id="period">${options(["周报", "季度总结", "年度总结"], 0)}</select><select id="reportFolder" title="保存目录">${[reportBase, ...paths.filter((p) => p.startsWith(reportBase) && p.endsWith("/"))].map((p) => `<option value="${esc(p)}" ${p === folder ? "selected" : ""}>${esc(p)}</option>`).join("")}</select><input id="date" type="date" value="${day()}">${btn("generate", "file-plus", "本地生成")}${prefs.Enabled ? btn("prepareAI", "sparkles", "AI 生成") : ""}</div></div>`,
  );
}
async function generate(useAI = false) {
  reportDestination = $("#reportFolder").value;
  let anchor = $("#date").value || day(),
    period = +$("#period").value;
  let d = new Date(anchor + "T12:00:00");
  if (!period) d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  else d.setMonth(period === 1 ? Math.floor(d.getMonth() / 3) * 3 : 0, 1);
  let start = day(d);
  if (!period) d.setDate(d.getDate() + 7);
  else d.setMonth(d.getMonth() + (period === 1 ? 3 : 12));
  let end = day(d),
    title = ["周报", "季度总结", "年度总结"][period];
  let inside = (e) => e.date >= start && e.date < end && e.date <= day();
  let source = items().filter((x) => x.events.some(inside));
  let lines = [`# ${title} ${start} 至 ${day(end, -1)}`];
  for (let type of types) {
    let group = source.filter((x) => types[x.type] === type);
    if (!group.length) continue;
    lines.push(`\n## ${type}（${group.length} 项）`);
    for (let x of group) {
      let events = x.events.filter(inside),
        last = x.events.find((e) => e.kind === "state" && e.date < end);
      let notes = events
        .filter((e) => e.kind === "note")
        .reverse()
        .map((e) => e.text);
      lines.push(
        `- ${x.title}（${states[end > day() ? x.s : (last?.s ?? events[0].s)]}）${end > day() ? percentText(x) : ""}${notes.join("。") || "待补充进展"}`,
      );
    }
  }
  lines.push("\n## 后续计划");
  for (let x of source)
    if (x.next && x.s !== config.done && end > day())
      lines.push("- " + x.title + " · " + x.next);
  let draft = lines.join("\n");
  for (let x of items())
    for (let k of ["主机 ID", "账号", "资源池", "工单号"])
      if (x.fields[k]) draft = draft.replaceAll(x.fields[k], "[已隐藏]");

  if (useAI) {
    if (!source.length) return toast("该时间段没有工作记录");
    show(
      `<div class="manage"><h2>AI 生成 · ${title}</h2><p>核对将发送到 ${esc(prefs.Endpoint)} 的内容 · ${esc(prefs.Model)}</p><textarea id="payload"></textarea><div class="line">${btn("close", "", "取消")}<button id="writeAI" class="primary">发送并生成</button></div><p id="aiStatus"></p></div>`,
    );
    $("#payload").value = draft;
    const button = $("#writeAI"),
      area = $("#payload"),
      msg = $("#aiStatus");
    let generated = false;
    button.onclick = async () => {
      if (generated) {
        await storeReport(start, title, area.value);
        return;
      }
      button.disabled = true;
      msg.textContent = "正在生成…";
      try {
        const text = await aiCall(area.value, false, title);
        area.value = text;
        generated = true;
        button.textContent = "保存到工作报告";
        msg.textContent = "AI 已生成，可编辑后保存。";
      } catch (e) {
        msg.textContent = e.message;
      } finally {
        button.disabled = false;
      }
    };
    return;
  }
  await storeReport(start, title, draft);
}
async function storeReport(start, title, draft) {
  let p = `${reportDestination}${start} ${title}.md`;
  await refreshPaths();
  if (paths.includes(p)) p = p.replace(".md", " " + Date.now() + ".md");
  modal.close();
  await createDoc(p, draft);
}
function leave() {
  if (dirty && !confirm("放弃尚未保存的修改？")) return false;
  dirty = false;
  return true;
}
function go(i, p = "", k = "") {
  facets = {};
  tagFilter = "";
  page = i;
  showDone = !!k && get(k)?.s === config.done;
  project = p;
  q = filter = priority = "";
  selected = k;
  folder = path = "";
  list = false;
  document.body.classList.remove("menu");
  render();
}
function openItem(x) {
  category = x.type;
  setupCategories();
  go(x.archived ? 6 : 7, "", x.id);
}
document.oninput = (e) => {
  if (e.target.closest(".editor,#markdown,#note,#newTask,.prefs")) dirty = true;
};
window.onbeforeunload = (e) => {
  if (dirty || busy) {
    e.preventDefault();
    e.returnValue = "";
  }
};
document.onclick = async (e) => {
  const clickPath = e.composedPath();
  const sub = $(".record.editingSub");
  if (
    sub &&
    (!clickPath.includes(sub) || e.target.closest("[data-act]")) &&
    !(await sub.finish())
  )
    return;
  if (
    taskWriter &&
    !clickPath.includes($(".taskBody")) &&
    !e.target.closest(".inlineSave")
  ) {
    if (!(await $(".taskProps").finishDescription())) return;
  }
  if (e.target.closest("select")) return;
  let target = e.target.closest("[data-act]");
  if (!target || busy) return;
  let [a, k] = target.dataset.act.split(":"),
    i = +k,
    x = structuredClone(get(selected));
  if (a === "commitTask") return $(".taskProps").requestSubmit();
  if (a === "revert") {
    dirty = !!($("#note")?.value || $("#newTask")?.value);
    $(".taskProps").reset();
    return readItem(x);
  }

  if (a === "linkTasks") {
    $(".links").hidden = !$(".links").hidden;
    return;
  }
  if (a === "insertImage") return $("#attachments").click();
  if (
    $(".inlineSave:not([hidden])") &&
    ![
      "dirOpen",
      "dirCopy",
      "dirAdd",
      "dirUp",
      "dirRemove",
      "projectNew",
      "file",
      "prev",
      "more",
    ].includes(a)
  )
    return toast("请先保存或撤销任务修改");
  if (a === "projectNew") return taskAction(a);
  if (a.startsWith("dir")) return folderAction(a, i);
  if (a === "testAI") return testAI();
  if (a === "polish") return polish();
  if (a === "accept" || a === "reject") return;
  if (["menu", "close", "extract", "copy"].includes(a)) {
    if (a === "menu") document.body.classList.toggle("menu");
    if (a === "close") modal.close();

    if (a === "copy") {
      await navigator.clipboard.writeText(physicalPath());
      toast("已复制路径");
    }
    return;
  }
  if (
    ![
      "append",
      "saveDoc",
      "sub",
      "add",
      "rename",
      "delete",
      "backup",
      "file",
      "more",
      "prev",
    ].includes(a) &&
    !leave()
  )
    return;
  if (
    [
      "cardMenu",
      "addCard",
      "addProj",
      "addCol",
      "renameCol",
      "renameProj",
      "removeCol",
      "removeProj",
      "colMenu",
      "projectMenu",
      "doneCol",
      "tags",
      "flag",
      "due",
      "completedAt",
      "pencil",
    ].includes(a)
  )
    return boardAction(a, k, target);
  if (
    [
      "category",
      "categoryNew",
      "categoryEdit",
      "track",
      "subedit",
      "subdel",
    ].includes(a)
  )
    return taskAction(a, i, x);
  if (a === "showDone") {
    showDone = !showDone;
    if (!showDone && facets.state === String(config.done)) delete facets.state;
    return workspace();
  }
  if (a === "clearFilters") {
    showDone = false;
    facets = {};
    q = "";
    return workspace();
  }
  if (a === "trash" || a === "restore") {
    const t = structuredClone(items(true).find((y) => y.id === k));
    if (
      a === "trash" &&
      !confirm("将「" + t.title + "」移到回收站？可恢复任务和附件。")
    )
      return;
    t.deleted = a === "trash" ? minute() : "";
    if (!t.deleted && !config.order.includes(t.s)) t.s = config.order[0];
    t.events.unshift(
      event(t.deleted ? "移到回收站" : "恢复任务", t.s, day(), "edit"),
    );
    await save(t);
    render();
    toast(t.deleted ? "已移到回收站" : "任务已恢复");
    return;
  }
  if (a === "space") return spaceMenu();
  if (a === "switch") return switchSpace(k);
  if (a === "deleteReport") {
    if (!confirm("删除本地报告 " + path + "？")) return;
    await docs("delete", path, "", docRev);
    await openDoc(folder);
    return;
  }
  if (a === "page") {
    if (i === 4 || i === 10) await refreshPaths();
    go(i);
  } else if (a === "project") go(0, projects()[i]);
  else if (a === "finish") {
    let t = get(k);
    await changeState(
      t,
      t.s === config.done
        ? config.order.find((s) => s !== config.done)
        : config.done,
    );
    render();
  } else if (a === "report") reportMenu();
  else if (a === "prepareAI") await generate(true);
  else if (a === "generate") await generate();
  else if (a === "open") openItem(get(k));
  else if (a === "select") {
    selected = k;
    workspace();
  } else if (a === "list" || a === "board") {
    list = a === "list";
    render();
  } else if (a === "new") startTask(fresh(i));
  else if (a === "cancel") render();
  else if (a === "archive") {
    await save({
      ...x,
      archived: !x.archived,
      events: [
        event(x.archived ? "恢复" : "归档", x.s, day(), "edit"),
        ...x.events,
      ],
    });
    render();
  } else if (["append", "toggle", "sub"].includes(a)) {
    if (a === "append") {
      let text = $("#note").value.trim();
      if (!text) return;
      x.events.unshift(event(text, x.s, $("#when").value || day()));
    } else {
      if (a === "toggle") x.tasks[i].done = !x.tasks[i].done;
      else {
        let text = $("#newTask").value.trim();
        if (!text) return;
        x.tasks.push({ text, done: false });
      }
      let t = a === "toggle" ? x.tasks[i] : x.tasks.at(-1);
      x.events.unshift(
        event(
          (t.done ? "完成：" : a === "sub" ? "新增：" : "重开：") + t.text,
          x.s,
        ),
      );
    }
    await save(x);
    dirty = false;
    readItem(x);
  } else if (a === "pick" || a === "folder") $("#" + a).click();
  else if (a === "file") preview(i);
  else if (a === "deleteFile") {
    const file = x.files[i];
    if (
      !file ||
      !confirm(
        "删除附件「" + file.name + "」？关联目录中的文件和共享原件将保留。",
      )
    )
      return;

    x.files.splice(i, 1);
    if (!x.files.some((f) => f.key === file.key))
      x.notes = x.notes
        .replaceAll("![图片](/files/" + file.key + ")", "")
        .trim();
    x.events.unshift(event("删除附件：" + file.name, x.s, day(), "file"));
    await save(x);
    readItem(
      x,
      Math.max(
        0,
        Math.min(x.files.length - 1, activeFile - Number(i < activeFile)),
      ),
      i === activeFile ? 0 : offset,
    );
  } else if (a === "more" || a === "prev")
    preview(activeFile, offset + (a === "more" ? 262144 : -262144));
  else if (a === "doc") {
    let p = paths[i];
    if (p.endsWith("/") && expanded.has(p)) {
      expanded.delete(p);
      folder = p.slice(0, -1).replace(/[^/]*$/, "");
      path = "";
      library();
    } else await openDoc(p);
  } else if (a === "root") await openDoc(page === 10 ? reportBase : "");
  else if (a === "up") await openDoc(folder.replace(/[^/]+\/$/, ""));
  else if (a === "reload") {
    await refreshPaths();
    if (!paths.includes(path)) path = "";
    library();
  } else if (a === "docEdit") await readDoc(true);
  else if (a === "discard") await readDoc();
  else if (a === "saveDoc") {
    await docs("write", path, $("#markdown").value, docRev);
    dirty = false;
    await readDoc();
    toast("已保存到本地");
  } else if (a === "mkdir" || a === "create") {
    let name = prompt(a === "mkdir" ? "目录名" : "文档名")?.trim();
    if (!name || name.includes("/") || (!folder && name === "工作报告")) return;
    if (a === "mkdir") {
      await docs("mkdir", folder + name);
      await openDoc(folder + name + "/");
    } else {
      let title = name.replace(/\.md$/i, "");
      await createDoc(folder + title + ".md", "# " + title + "\n\n", true);
    }
  } else if (
    a === "backup" &&
    confirm("下载包含全部工作区、原始附件和 Markdown 文件的未加密备份？")
  )
    location.href = "/backup";
};
document.onchange = async (e) => {
  let el = e.target;
  if (!el.dataset.status || $(".inlineSave:not([hidden])")) return;

  let x = get(el.dataset.status);
  if (!leave()) {
    el.value = x.s;
    return;
  }
  await changeState(x, +el.value);
  render();
};
document.ondblclick = (e) => {
  let h = e.target.closest(".lane .heading strong");
  if (h) boardAction("renameCol", h.closest(".lane").dataset.s, h);
};
document.onkeydown = (e) => {
  if (e.key === "Enter" && e.target.matches("article")) e.target.click();
};
document.ondragover = (e) => e.preventDefault();
window.onunhandledrejection = (e) => toast(e.reason.message || "操作失败");
async function start() {
  db = await (await api("/api/items")).json();
  await init();
  render();
}
start();
const archiveSlots = new Map();
setInterval(async () => {
  if (
    !config?.archiveStart ||
    busy ||
    dirty ||
    document.hidden ||
    taskWriter ||
    $(".editingSub")
  )
    return;
  const id = config.id;
  try {
    const slot = await (
      await api("/api/archive-check?id=" + encodeURIComponent(id))
    ).json();
    if (!slot || archiveSlots.get(id) === slot || config.id !== id) return;
    if (new Date(slot).getTime() < config.archiveStart) return;
    const latest = await (await api("/api/items")).json();
    if (config.id !== id || busy || dirty || taskWriter || $(".editingSub"))
      return;
    let updated = false;
    for (const row of latest) {
      const local = db.find((r) => r.ID === row.ID);
      if (
        row.Data.demo === demo &&
        local &&
        row.Version > local.Version &&
        row.Data.archived
      ) {
        Object.assign(local, row);
        updated = true;
      }
    }
    archiveSlots.set(id, slot);
    if (updated && [0, 1, 6, 7].includes(page)) render();
  } catch {
    /* Retry when the local service is available. */
  }
}, 30000);
