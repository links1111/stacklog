let prefs;
async function settingsPage() {
  prefs = await (await api("/api/settings")).json();
  if (page !== 8) return;
  let p = prefs;
  $("section").innerHTML =
    `<form class="prefs"><div class="line title"><h1>设置</h1><span class="push"></span><button class="primary">${icon("check")}保存更改</button></div>
<h2>${icon("hard-drive")}数据与备份</h2>
<label>保存目录<input required name="dir" value="${esc(p.Dir)}"></label>
<p>所有工作区的数据库、附件和 Markdown 将一起复制至新的空目录，旧副本保留。迁移前请关闭外部编辑器。</p>
<div class="line">${btn("backup", "download", "下载完整备份")}</div>
<h2>${icon("columns-3")}当前工作区</h2>
<div class="grid"><label>完成状态<select name="done"><option value="">不指定</option>${config.order.map((s) => `<option value="${s}" ${s === config.done ? "selected" : ""}>${esc(states[s])}</option>`).join("")}</select></label>
<label>默认任务类型<select name="kind">${options(types, config.kind ?? 0)}</select></label>
<label>默认优先级<select name="priority">${options(pri, config.priority ?? 1)}</select></label></div>
<label>周报生成提示词<textarea name="weekly" maxlength="5000" placeholder="例如：按项目分组，分为本周成果、风险、下周计划。">${esc(config.weekly || "")}</textarea></label><h2>${icon("sparkles")}AI 报告生成与润色</h2>
<label class="line"><input name="enabled" type="checkbox" ${p.Enabled ? "checked" : ""}>启用 AI 报告生成与润色</label>
<label>接口协议<select name="protocol">${[
      ["auto", "自动识别"],
      ["anthropic", "Anthropic Messages · x-api-key"],
      ["chat", "Chat Completions · Bearer"],
    ]
      .map(
        ([key, t]) =>
          `<option value="${key}" ${p.Protocol === key ? "selected" : ""}>${t}</option>`,
      )
      .join(
        "",
      )}</select></label><p>通用网关的 /v1 默认按 Chat Completions 处理。使用 Anthropic 网关时请选择 Anthropic Messages，保存后测试连接。</p><label>接口地址（支持 /v1 或完整地址）<input name="endpoint" type="url" placeholder="https://example.com/v1/chat/completions" value="${esc(p.Endpoint)}"></label>
<div class="grid"><label>模型名称<input name="model" value="${esc(p.Model)}"></label><label>连接与润色超时（秒）<input name="timeout" min="5" max="300" type="number" required value="${p.Timeout}"></label><label>报告生成超时（秒）<input type="number" required min="30" max="900" name="reportTimeout" value="${p.ReportTimeout || 300}"></label></div>
<label>API Key<input type="password" name="key" autocomplete="new-password" placeholder="${p.HasKey ? "已保存，留空保持原值" : "本地模型可留空"}"></label>
${p.HasKey ? `<label class="line"><input type="checkbox" name="clear">清除已保存的密钥</label>` : ""}
<p>更换地址后需重新填写密钥。密钥以明文保存在仅当前用户可读写的 ${esc(p.Base)}/settings.json，不随备份导出。</p>
<div class="line">${btn("testAI", "plug-zap", "测试已保存的连接")}<span id="testResult"></span></div>
</form>`;
  let form = $(".prefs");
  form.elements.weekly.closest("label").insertAdjacentHTML(
    "beforebegin",
    `
  <label class="line"><input type="checkbox" name="autoArchive" ${config.archiveStart ? "checked" : ""}>每周自动归档已完成任务并生成周报</label>
  <div class="grid"><label>归档日<select name="archiveDay">${[1, 2, 3, 4, 5, 6, 0].map((n) => `<option value="${n}" ${n === (config.archiveDay ?? 1) ? "selected" : ""}>周${"日一二三四五六"[n]}</option>`).join("")}</select></label>
  <label>归档时间（本地时间）<input name="archiveTime" type="time" required value="${esc(config.archiveTime || "09:00")}"></label></div>`,
  );
  icons();
  form.onsubmit = async (e) => {
    e.preventDefault();
    let d = new FormData(form);
    if (d.has("autoArchive") && !d.get("done"))
      return toast("请先指定完成状态");
    let Dir = d.get("dir").trim();
    if (Dir !== p.Dir && !confirm("确认复制全部数据并切换保存目录？")) return;
    busy = true;
    try {
      let payload = {
        Dir,
        Enabled: d.has("enabled"),
        Protocol: d.get("protocol"),
        Endpoint: d.get("endpoint"),
        Model: d.get("model"),
        Timeout: +d.get("timeout"),
        ReportTimeout: +d.get("reportTimeout"),
        Key: d.get("key"),
        Clear: d.has("clear"),
        Revision: p.Revision,
      };
      prefs = await (
        await api("/api/settings", JSON.stringify(payload))
      ).json();
      const done = d.get("done") === "" ? null : +d.get("done");
      const archiveDay = +d.get("archiveDay"),
        archiveTime = d.get("archiveTime");
      const same =
        archiveDay === config.archiveDay &&
        archiveTime === config.archiveTime &&
        done === config.done;
      config.archiveStart = d.has("autoArchive")
        ? (same && config.archiveStart) || Date.now()
        : 0;
      Object.assign(config, { done, archiveDay, archiveTime });
      config.weekly = d.get("weekly").trim();
      config.kind = +d.get("kind");
      config.priority = +d.get("priority");
      await save(config);
      await refreshPaths();
      dirty = false;
      await settingsPage();
      toast("已保存设置");
    } finally {
      busy = false;
    }
  };
}
async function aiCall(text, test, report = "") {
  return (
    await api(
      "/api/ai",
      JSON.stringify({
        Report: report,
        Prompt: report === "周报" ? config.weekly || "" : "",
        Text: text,
        Test: test,
        Revision: prefs.Revision,
      }),
    )
  ).text();
}
async function testAI() {
  let result = $("#testResult");
  if (!prefs.Enabled) {
    result.textContent = "请先启用并保存 AI 设置";
    return;
  }
  result.textContent = "正在连接…";
  try {
    await aiCall("", true);
    result.textContent = "连接成功";
  } catch (e) {
    result.textContent = e.message;
  }
}
function polish() {
  let source = $("#markdown");
  show(
    `<div class="manage"><div class="line"><h2>核对发送内容</h2><span class="push"></span>${btn("close", "x", "", "关闭")}</div><p>${esc(prefs.Endpoint)} · ${esc(prefs.Model)}</p><textarea id="payload"></textarea><button id="sendAI" class="primary">发送并润色</button></div>`,
  );
  $("#payload").value = source.value;
  $("#sendAI").onclick = async (e) => {
    let button = e.currentTarget;
    button.disabled = true;
    button.textContent = "处理中…";
    try {
      let result = await aiCall($("#payload").value, false);
      if (!button.isConnected || !modal.open) return;
      $("#payload").value = result;
      button.textContent = "应用到编辑器";
      button.onclick = () => {
        source.value = $("#payload").value;
        source.dispatchEvent(new Event("input", { bubbles: true }));
        modal.close();
      };
    } catch (err) {
      button.textContent = "重试";
      toast(err.message);
    } finally {
      button.disabled = false;
    }
  };
}
