let tagFilter = "",
  pop,
  sortables = [];
const palette = [
  "#2563eb",
  "#0e9383",
  "#d97706",
  "#dc414d",
  "#8054cb",
  "#bc408e",
  "#52708c",
  "#459333",
];
const tagsOf = (x) => (config.tags || []).filter((t) => x.tags?.includes(t.id));
const tagHtml = (t) =>
  `<span class="tag" style="--ink:${color(t.color)}">${esc(t.name)}</span>`;
const color = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : palette[0]);
const compact = (a, i, t) => btn(a, i, "", t);
function dismiss() {
  pop?.remove();
  pop = null;
}
function floating(anchor, html) {
  dismiss();
  pop = document.createElement("div");
  pop.className = "flyout";
  pop.setAttribute("popover", "auto");
  pop.innerHTML = html;
  document.body.append(pop);
  pop.showPopover();
  icons();
  let r = anchor.getBoundingClientRect(),
    w = pop.offsetWidth,
    h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 10)) + "px";
  pop.style.top =
    Math.max(8, Math.min(r.bottom + 5, innerHeight - h - 10)) + "px";
  return pop;
}
function card(x) {
  const finished = completionTime(x);
  let done = x.tasks.filter((t) => t.done).length,
    count = x.events.filter((e) => e.kind === "note").length;
  return `<article class="${x.s === config.done ? "finished" : ""}" tabindex="0" data-id="${x.id}" data-act="open:${x.id}">
<div class="line">${badge(x)}<small>${number(x)}</small><span class="push shortcuts">${compact("pencil:" + x.id, "pencil", "编辑")}${compact("tags:" + x.id, "tags", "标签")}${compact("due:" + x.id, "calendar-plus", "截止日期")}</span><button class="flag p${x.p}" data-act="flag:${x.id}" title="${pri[x.p]}优先级">${icon("flag")}</button></div>
<div class="cardBody"><h3>${esc(x.title)}</h3>${tagsOf(x).length ? `<button class="tagrow" data-act="tags:${x.id}">${tagsOf(x).map(tagHtml).join("")}</button>` : ""}${x.notes ? `<p>${esc(x.notes)}</p>` : ""}
${x.tasks.length ? `<div class="line progress">${icon("list-checks")}<progress value="${done}" max="${x.tasks.length}"></progress>${done}/${x.tasks.length}</div>` : ""}</div>
${percentText(x) ? `<small>${percentText(x)}</small>` : ""}${config.done != null && x.s === config.done ? `<footer><button title="修改完成时间" data-act="completedAt:${x.id}">${icon("calendar-check")}完成 ${finished ? stamp(finished.slice(5)) : "补录时间"}</button></footer>` : ""}<footer>${x.due ? `<button data-act="due:${x.id}" class="${x.s !== config.done && x.due <= minute() ? "urgent" : ""}">${icon("calendar-days")}${stamp(x.due.slice(5))}</button>` : ""}<span class="push"></span>${x.files.length ? icon("paperclip") + x.files.length : ""}${count ? icon("message-square") + count : ""}${status(x)}${compact("cardMenu:" + x.id, "ellipsis", "更多操作")}</footer></article>`;
}
function board() {
  sortables.forEach((s) => s.destroy());
  sortables = [];
  let rows = visible(),
    view = $("#view");
  $("#count").textContent = rows.length;
  view.style.setProperty("--cols", config.order.length);
  view.innerHTML = list
    ? `<div class="list">${rows.map(card).join("") || "暂无记录"}</div>`
    : config.order
        .map((s) => {
          let a = rows.filter((x) => x.s === s);
          return `<div style="--tone:${tone(s)}" class="lane s${s}" data-s="${s}"><div class="line heading">${icon("grip-vertical")}<strong title="双击重命名">${esc(states[s])}</strong><small>${a.length}</small><span class="push"></span>${compact("addCard:" + s, "plus", "快速添加任务")}${compact("colMenu:" + s, "ellipsis", "列操作")}</div><div class="stack">${a.map(card).join("")}</div><button class="add" data-act="addCard:${s}">${icon("plus")}添加任务</button></div>`;
        })
        .join("") +
      `<div class="endLane">${btn("addCol", "plus", "添加列")}</div>`;
  icons();
  if (list) return;
  const base = {
    animation: 160,
    delay: 150,
    delayOnTouchOnly: true,
    ghostClass: "ghost",
    filter: "button,input,select,textarea,option",
    preventOnFilter: false,
    onStart: dismiss,
  };
  sortables.push(
    new Sortable(view, {
      ...base,
      draggable: ".lane",
      handle: ".heading",
      onEnd: async (e) => {
        if (e.oldIndex === e.newIndex) return;
        config.order = Array.from(
          view.querySelectorAll(".lane"),
          (el) => +el.dataset.s,
        );
        await save(config);
        board();
      },
    }),
  );
  for (let stack of view.querySelectorAll(".stack")) {
    sortables.push(
      new Sortable(stack, {
        ...base,
        group: "tasks",
        draggable: "article",
        onEnd: async (e) => {
          if (e.to === e.from && e.oldIndex === e.newIndex) return;
          let x = get(e.item.dataset.id),
            s = +e.to.parentElement.dataset.s;
          let prev = get(e.item.previousElementSibling?.dataset.id),
            next = get(e.item.nextElementSibling?.dataset.id);
          let rank =
            prev && next
              ? ((prev.rank || 0) + (next.rank || 0)) / 2
              : prev
                ? (prev.rank || 0) - 1024
                : next
                  ? (next.rank || 0) + 1024
                  : Date.now();
          if (
            prev &&
            next &&
            (!(rank < (prev.rank || 0)) || !(rank > (next.rank || 0)))
          ) {
            let ids = Array.from(
              e.to.querySelectorAll("article"),
              (el) => el.dataset.id,
            );
            for (let [i, key] of ids.entries()) {
              let r = (ids.length - i) * 1024;
              if (key === x.id) rank = r;
              else await save({ ...get(key), rank: r });
            }
          }
          await changeState(x, s, rank);
          board();
        },
      }),
    );
  }
}
function inlineName(host, value, placeholder, commit, reset) {
  dismiss();
  host.innerHTML = `<div class="inlineName"><input placeholder="${esc(placeholder)}" value="${esc(value)}">${compact("accept", "check", "保存")}${compact("reject", "x", "取消")}</div>`;
  icons();
  let input = host.querySelector("input");
  input.scrollIntoView({ block: "nearest", inline: "nearest" });
  input.focus();
  input.select();
  let apply = async () => {
    if (!input.value.trim()) return input.focus();
    if (input.disabled) return;
    input.disabled = true;
    try {
      await commit(input.value.trim());
    } finally {
      input.disabled = false;
    }
  };
  host.querySelector('[data-act="accept"]').onclick = apply;
  host.querySelector('[data-act="reject"]').onclick = reset;
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") apply();
    if (e.key === "Escape") reset();
  };
}
async function updateName(col, index, value) {
  let names = col ? states : projects(),
    old = names[index];
  if (
    value &&
    value !== old &&
    (col ? config.order.map((s) => states[s]) : names).includes(value)
  )
    return toast("名称已存在");
  if (col) {
    if (index === undefined) {
      config.order.push(states.length);
      states.push(value);
    } else if (value) states[index] = value;
    else {
      if (config.order.length === 1) return toast("至少保留一列");
      let target = config.order.find((n) => n !== index);
      if (!confirm(`删除「${old}」？该列任务将移到「${states[target]}」。`))
        return;
      for (let x of items().filter((x) => x.s === index))
        await changeState(x, target);
      config.order = config.order.filter((n) => n !== index);
      if (config.done === index) config.done = null;
    }
    config.states = [...states];
  } else {
    if (!value && !confirm(`删除项目「${old}」？保留所有任务并解除项目关联。`))
      return;
    if (index === undefined) names.push(value);
    else {
      for (let x of items().filter((x) => x.project === old))
        await save({ ...x, project: value });
      names[index] = value;
      if (project === old) project = value;
    }
    config.projects = names.filter(Boolean);
  }
  await save(config);
  dismiss();
  render();
  if (col && index === undefined)
    $("#view").scrollLeft = $("#view").scrollWidth;
}
function labelMenu(el, x) {
  const menu = floating(
    el,
    `<strong>标签</strong><div class="taglist">${config.tags.map((t) => `<div class="line"><button data-tag="${t.id}">${icon(x.tags?.includes(t.id) ? "square-check" : "square")}${tagHtml(t)}</button><button title="编辑标签" data-mod="${t.id}">${icon("pencil")}</button></div>`).join("")}</div><form><input name="label" placeholder="新标签名称" maxlength="24" required><div class="swatches">${palette.map((c, i) => `<input type="radio" name="color" value="${c}" style="--ink:${c}" aria-label="${c}" ${i ? "" : "checked"}>`).join("")}</div><div class="line"><button class="primary">创建并添加</button><button hidden type="button" class="danger">删除标签</button></div></form>`,
  );
  let form = menu.querySelector("form"),
    editing;
  let update = async (key) => {
    let tags = new Set(x.tags || []);
    if (tags.has(key)) tags.delete(key);
    else tags.add(key);
    await save({ ...x, tags: [...tags] });
    dismiss();
    render();
  };
  for (let b of menu.querySelectorAll("[data-tag]"))
    b.onclick = () => update(b.dataset.tag);
  for (let b of menu.querySelectorAll("[data-mod]"))
    b.onclick = () => {
      editing = config.tags.find((t) => t.id === b.dataset.mod);
      form.elements.label.value = editing.name;
      form.elements.color.value = editing.color;
      form.querySelector(".primary").textContent = "保存修改";
      form.querySelector(".danger").hidden = false;
      form.elements.label.focus();
    };
  form.onsubmit = async (e) => {
    e.preventDefault();
    let name = form.elements.label.value.trim(),
      color = form.elements.color.value;
    if (!name || config.tags.some((t) => t.name === name && t !== editing))
      return toast("标签名称为空或已存在");
    let t = editing || { id: id() };
    Object.assign(t, { name, color });
    if (!editing) config.tags.push(t);
    await save(config);
    if (!editing) await update(t.id);
    else {
      dismiss();
      render();
    }
  };
  form.querySelector(".danger").onclick = async () => {
    if (!confirm("从所有任务删除该标签？")) return;
    config.tags = config.tags.filter((t) => t !== editing);
    if (tagFilter === editing.id) tagFilter = "";
    await save(config);
    dismiss();
    render();
  };
}
async function boardAction(a, k, el) {
  const i = +k,
    x = get(k);
  if (a === "cardMenu") {
    let menu = floating(
      el,
      `<strong>${number(x)}</strong>` +
        (config.done !== null && config.order.length > 1
          ? btn(
              "finish:" + k,
              "circle-check",
              config.done === x.s ? "重新打开" : "标记完成",
            )
          : "") +
        btn("pencil:" + k, "pencil", "编辑任务") +
        `<button data-copy>${icon("copy")}复制任务</button><button data-archive>${icon("archive")}归档</button>` +
        btn("trash:" + k, "trash-2", "删除任务"),
    );
    menu.querySelector("[data-copy]").onclick = () => {
      dismiss();
      startTask({
        ...fresh(x.s),
        title: x.title + " 副本",
        type: x.type,
        notes: x.notes,
        project: x.project,
        p: x.p,
        tags: x.tags,
        fields: x.fields,
        tasks: x.tasks.map((t) => ({ ...t, done: false })),
      });
    };
    menu.querySelector("[data-archive]").onclick = async () => {
      await save({
        ...x,
        archived: true,
        events: [event("归档", x.s, day(), "edit"), ...x.events],
      });
      dismiss();
      board();
      toast("已移至归档");
    };
    return;
  }
  if (a === "colMenu" || a === "projectMenu") {
    let col = a === "colMenu";
    floating(
      el,
      btn((col ? "renameCol:" : "renameProj:") + i, "pencil", "重命名") +
        (col
          ? btn(
              "doneCol:" + i,
              "circle-check",
              config.done === i ? "取消完成状态" : "设为完成状态",
            )
          : "") +
        btn((col ? "removeCol:" : "removeProj:") + i, "trash-2", "删除"),
    );
  } else if (a === "doneCol") {
    config.done = config.done === i ? null : i;
    await save(config);
    dismiss();
    render();
  } else if (a === "removeCol" || a === "removeProj")
    await updateName(a === "removeCol", i, "");
  else if (["addCol", "addProj", "renameCol", "renameProj"].includes(a)) {
    let col = a.endsWith("Col"),
      add = a.startsWith("add");
    let host = col
      ? $(add ? ".endLane" : `[data-s="${i}"] .heading`)
      : add
        ? $(".projects").appendChild(document.createElement("div"))
        : $(`[data-act="project:${i}"]`).parentElement;
    inlineName(
      host,
      add ? "" : col ? states[i] : projects()[i],
      col ? "列名称" : "项目名称",
      (v) => updateName(col, add ? undefined : i, v),
      render,
    );
  } else if (a === "addCard") {
    let lane = el.closest(".lane");
    inlineName(
      lane.querySelector(".composer") ||
        lane.appendChild(
          Object.assign(document.createElement("div"), {
            className: "composer",
          }),
        ),
      "",
      "任务标题",
      async (title) => {
        let y = fresh(i);
        Object.assign(y, {
          title,
          num: Math.max(0, ...items(true).map((x) => x.num)) + 1,
          rank: Date.now(),
          tags: tagFilter ? [tagFilter] : [],
          events: [event("创建记录", i, day(), "state")],
        });
        await save(y);
        board();
      },
      board,
    );
  } else if (a === "tags") labelMenu(el, x);
  else if (a === "pencil") {
    dismiss();
    startTask(x);
  } else if (a === "due" || a === "completedAt" || a === "flag") {
    const completion = a === "completedAt";
    let menu = floating(
      el,
      completion
        ? `<input aria-label="完成时间" type="datetime-local" required value="${esc(completionTime(x))}"><button>保存完成时间</button>`
        : a === "due"
          ? `<input type="datetime-local" value="${dt(x.due)}"><button>清除日期</button>`
          : pri
              .map(
                (p, n) =>
                  `<button class="p${n}">${icon("flag")}${p}优先级</button>`,
              )
              .join(""),
    );
    let set = async (obj) => {
      await save({
        ...x,
        ...obj,
        events: [
          event(
            completion
              ? "修改完成时间：" + stamp(obj.completedAt)
              : a === "due"
                ? "更新到期时间"
                : "更新优先级",
            x.s,
            day(),
            "edit",
          ),
          ...x.events,
        ],
      });
      dismiss();
      board();
    };
    if (completion) {
      const field = menu.querySelector("input");
      menu.querySelector("button").onclick = () => {
        if (field.reportValidity()) set({ completedAt: field.value });
      };
      return;
    }
    if (a === "due")
      menu.querySelector("input").onchange = (e) =>
        set({ due: e.target.value });
    menu
      .querySelectorAll("button")
      .forEach(
        (b, n) => (b.onclick = () => set(a === "due" ? { due: "" } : { p: n })),
      );
  }
}

document.addEventListener("contextmenu", (e) => {
  let card = e.target.closest("article[data-id]");
  if (card) {
    e.preventDefault();
    boardAction(
      "cardMenu",
      card.dataset.id,
      card.querySelector("[data-act^=cardMenu]"),
    );
  }
});
