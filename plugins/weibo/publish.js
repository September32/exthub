const configEl = document.getElementById("config");
const composeEl = document.getElementById("compose");
const retweetOfEl = document.getElementById("retweetOf");
const privateEl = document.getElementById("private");
const publishBtn = document.getElementById("publish");
const publishStatusEl = document.getElementById("publishStatus");
const imageStripEl = document.getElementById("imageStrip");
const imagePreviewEl = document.getElementById("imagePreview");
const imagePreviewImgEl = document.getElementById("imagePreviewImg");

const MAX_IMAGES = 9;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

let configured = false;
let publishing = false;
let statusMode = "idle"; // idle | publishing | result
let previewImageId = null;
/** @type {{ id: string, mime: string, bytes: Uint8Array, previewUrl: string }[]} */
let images = [];

function renderStatusHint() {
  if (statusMode === "publishing") {
    publishStatusEl.textContent = "发布中…";
    publishStatusEl.className = "muted";
    return;
  }
  if (statusMode === "result") return;

  if (!configured) {
    publishStatusEl.textContent = "请先在扩展设置中配置站点地址和令牌。";
  } else if (!composeEl.value.trim() && !images.length && !retweetOfEl.value.trim()) {
    publishStatusEl.textContent = "输入正文、粘贴截图或填写转发 ID 后点击发布。";
  } else if (retweetOfEl.value.trim() && privateEl.checked) {
    publishStatusEl.textContent = "将以私密转发发布，仅登录镜像站后可查看。";
  } else if (retweetOfEl.value.trim()) {
    publishStatusEl.textContent = "将以公开转发发布，所有人可见。";
  } else if (privateEl.checked) {
    publishStatusEl.textContent = "将以私密方式发布，仅登录镜像站后可查看。";
  } else {
    publishStatusEl.textContent = "将以公开方式发布，所有人可见。";
  }
  publishStatusEl.className = "muted";
}

function setPublishStatus(msg, ok) {
  if (!msg) {
    statusMode = "idle";
    renderStatusHint();
    return;
  }
  statusMode = "result";
  publishStatusEl.textContent = msg;
  publishStatusEl.className = ok ? "ok" : "err";
}

function normalizeMime(type) {
  const lower = (type || "").toLowerCase().split(";")[0].trim();
  if (lower === "image/jpg") return "image/jpeg";
  return lower;
}

function revokeAllPreviews() {
  for (const img of images) URL.revokeObjectURL(img.previewUrl);
}

function clearImages() {
  closeImagePreview();
  revokeAllPreviews();
  images = [];
  renderImageStrip();
}

function renderImageStrip() {
  imageStripEl.innerHTML = "";
  imageStripEl.classList.toggle("has-images", images.length > 0);

  images.forEach((img, index) => {
    const item = document.createElement("div");
    item.className = "image-item";
    item.dataset.id = img.id;

    const previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "image-preview-trigger";
    previewBtn.title = "点击查看图片";
    previewBtn.addEventListener("click", () => openImagePreview(img.id));

    const thumb = document.createElement("img");
    thumb.src = img.previewUrl;
    thumb.alt = `图片 ${index + 1}`;
    previewBtn.appendChild(thumb);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "image-remove";
    removeBtn.title = "移除";
    removeBtn.textContent = "×";
    removeBtn.addEventListener("click", () => removeImage(img.id));

    const controls = document.createElement("div");
    controls.className = "image-controls";

    const leftBtn = document.createElement("button");
    leftBtn.type = "button";
    leftBtn.title = "左移";
    leftBtn.textContent = "←";
    leftBtn.disabled = index === 0;
    leftBtn.addEventListener("click", () => moveImage(img.id, -1));

    const indexEl = document.createElement("span");
    indexEl.className = "image-index";
    indexEl.textContent = String(index + 1);

    const rightBtn = document.createElement("button");
    rightBtn.type = "button";
    rightBtn.title = "右移";
    rightBtn.textContent = "→";
    rightBtn.disabled = index === images.length - 1;
    rightBtn.addEventListener("click", () => moveImage(img.id, 1));

    controls.append(leftBtn, indexEl, rightBtn);
    item.append(previewBtn, removeBtn, controls);
    imageStripEl.appendChild(item);
  });

  updatePublishState();
  if (statusMode !== "publishing" && statusMode !== "result") renderStatusHint();
}

function moveImage(id, delta) {
  const idx = images.findIndex((img) => img.id === id);
  if (idx < 0) return;
  const next = idx + delta;
  if (next < 0 || next >= images.length) return;
  const copy = images.slice();
  const [item] = copy.splice(idx, 1);
  copy.splice(next, 0, item);
  images = copy;
  renderImageStrip();
}

function removeImage(id) {
  const idx = images.findIndex((img) => img.id === id);
  if (idx < 0) return;
  if (previewImageId === id) closeImagePreview();
  URL.revokeObjectURL(images[idx].previewUrl);
  images.splice(idx, 1);
  renderImageStrip();
}

function openImagePreview(id) {
  const img = images.find((image) => image.id === id);
  if (!img) return;
  previewImageId = id;
  imagePreviewImgEl.src = img.previewUrl;
  imagePreviewEl.showModal();
}

function closeImagePreview() {
  if (imagePreviewEl.open) imagePreviewEl.close();
}

imagePreviewEl.addEventListener("click", (event) => {
  if (event.target === imagePreviewEl) closeImagePreview();
});
imagePreviewEl.addEventListener("close", () => {
  previewImageId = null;
  imagePreviewImgEl.removeAttribute("src");
});
document.getElementById("closeImagePreview").addEventListener("click", closeImagePreview);

async function addImageFile(file) {
  const mime = normalizeMime(file.type);
  if (!ALLOWED_TYPES.has(mime)) {
    setPublishStatus("不支持的图片格式", false);
    return;
  }
  if (images.length >= MAX_IMAGES) {
    setPublishStatus(`最多粘贴 ${MAX_IMAGES} 张图片`, false);
    return;
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const previewUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
  images.push({
    id: "img-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
    mime,
    bytes,
    previewUrl,
  });

  if (statusMode === "result") statusMode = "idle";
  renderImageStrip();
}

function handlePaste(event) {
  const items = event.clipboardData && event.clipboardData.items;
  if (!items) return;

  const imageItems = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === "file" && item.type.startsWith("image/")) {
      imageItems.push(item);
    }
  }
  if (!imageItems.length) return;

  event.preventDefault();
  for (const item of imageItems) {
    const file = item.getAsFile();
    if (file) void addImageFile(file);
  }
}

function blockFileDrop(event) {
  const types = event.dataTransfer && event.dataTransfer.types;
  if (!types) return;
  for (let i = 0; i < types.length; i++) {
    if (types[i] === "Files") {
      event.preventDefault();
      return;
    }
  }
}

async function renderConfig() {
  const cfg = await chrome.storage.local.get(["apiUrl", "token"]);
  configured = Boolean(cfg.apiUrl && cfg.token);

  if (configured) {
    configEl.innerHTML = `已连接：<span class="muted">${cfg.apiUrl}</span>`;
    configEl.className = "status-row ok";
  } else {
    configEl.textContent = "尚未配置，请先点“设置”填写站点地址和令牌。";
    configEl.className = "status-row err";
  }

  updatePublishState();
  renderStatusHint();
}

function updatePublishState() {
  const hasContent = composeEl.value.trim().length > 0 || images.length > 0 || retweetOfEl.value.trim().length > 0;
  publishBtn.disabled = !configured || publishing || !hasContent;
  composeEl.disabled = publishing;
  retweetOfEl.disabled = publishing;
}

async function publish() {
  const text = composeEl.value.trim();
  const retweetOf = retweetOfEl.value.trim();
  if ((!text && !images.length && !retweetOf) || !configured || publishing) return;

  publishing = true;
  publishBtn.textContent = "发布中…";
  statusMode = "publishing";
  renderStatusHint();
  updatePublishState();

  const payloadImages = images.map((img) => ({
    mime: img.mime,
    data: Array.from(img.bytes),
  }));

  try {
    const result = await __WEIBO_RUNTIME__.sendMessage({
      action: "publish",
      text,
      images: payloadImages,
      isPrivate: privateEl.checked,
      retweetOf,
    });
    if (result && result.ok) {
      composeEl.value = "";
      retweetOfEl.value = "";
      clearImages();
      const vis = privateEl.checked ? "私密" : "公开";
      setPublishStatus(retweetOf ? vis + "转发成功" : vis + "发布成功", true);
    } else {
      setPublishStatus((result && result.error) || "发布失败", false);
    }
  } catch (e) {
    setPublishStatus(e.message || "发布失败", false);
  } finally {
    publishing = false;
    publishBtn.textContent = "发布";
    updatePublishState();
  }
}

function onComposeChange() {
  if (statusMode === "result") statusMode = "idle";
  updatePublishState();
  renderStatusHint();
}

composeEl.addEventListener("input", onComposeChange);
retweetOfEl.addEventListener("input", onComposeChange);
privateEl.addEventListener("change", () => {
  if (statusMode === "result") statusMode = "idle";
  renderStatusHint();
});
composeEl.addEventListener("paste", handlePaste);
composeEl.addEventListener("dragover", blockFileDrop);
composeEl.addEventListener("drop", blockFileDrop);
document.addEventListener("dragover", blockFileDrop);
document.addEventListener("drop", blockFileDrop);

publishBtn.addEventListener("click", publish);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.apiUrl || changes.token) renderConfig();
});

document.addEventListener("DOMContentLoaded", renderConfig);
