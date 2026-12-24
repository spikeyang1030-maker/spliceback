// Each pane keeps its own controls and event handlers even while detached.
// The active document holds only one set of IDs at a time.
export function controls() {
  const root = document.body;
  const el = <T extends HTMLElement = HTMLElement>(id: string) => root.querySelector("#"+id)! as T;
  const button = (id: string) => el<HTMLButtonElement>(id);
  const input = (id: string) => el<HTMLInputElement>(id);
  const dialog = (id: string) => el<HTMLDialogElement>(id);
  const video = (id: string) => el<HTMLVideoElement>(id);
  const write = (id: string, message: string) => { el(id).textContent = message; };
  const show = (id: string, visible: boolean) => { el(id).hidden = !visible; };

  function range(id: string, frame: number, max: number) {
    const slider = input(id);
    slider.max = String(max);
    slider.value = String(frame);
    slider.style.setProperty("--pct", 100 * frame / Math.max(1, max) + "%");
  }
  return { el, button, input, dialog, video, write, show, range };
}

let chinese = location.hash === "#zh" || (location.hash !== "#en" && navigator.language.startsWith("zh"));
export function t(en: string, zh: string) { return chinese ? zh : en; }
export function translateLabels(toggle = false) {
  if (toggle) chinese = !chinese;
  document.documentElement.lang = t("en", "zh-CN");
  document.getElementById("lang")!.textContent = t("中文", "EN");
  for (const item of document.querySelectorAll<HTMLElement>("[data-zh]")) {
    item.dataset.en ??= item.textContent!;
    item.textContent = t(item.dataset.en, item.dataset.zh!);
  }
}

export function explain(code: string) {
  const reasons: Record<string,string> = {
    SESSION: t("Invalid or unsupported project. Use an original SpliceBack project up to 4 MiB.",
      "项目格式、版本或大小不受支持。请使用 4 MiB 以内的原始项目文件。"),
    SESSION_LIMIT: t("Review projects are limited to 10,000 shots and 4 MiB. Use Export timeline to keep your edit decisions.",
      "保存进度最多支持 1 万个镜头和 4 MiB。请用「导出时间线」保留剪辑决定。"),
    SESSION_SAMPLE: t("These files differ from this demo. Reopen the same exercise (Road trip, Sound or Street crossing), or select the original files.",
      "当前示例与进度里的素材不符。请打开保存时使用的示例（灯塔、有声或雁群），也可以手动选入原文件。"),
    SESSION_FILES: t("Media does not match the saved project. Check that you selected every original and the finished video.",
      "视频与保存的项目不一致。请检查是否选择了原来的成片及全部原素材。"),
    SESSION_AMBIGUOUS: t("Several files look identical. Restore their original names before reopening.",
      "多份素材内容相同。请还原原始文件名后重新打开。"),
    SESSION_CRYPTO: t("Media verification is unavailable. Use HTTPS or the downloaded app in Chrome or Edge.",
      "当前无法校验文件。请在 Chrome 或 Edge 上使用 HTTPS 或下载的离线版。"),
    BROWSER: t("Use recent desktop Chrome or Edge with WebCodecs enabled.", "请使用支持 WebCodecs 的新版桌面 Chrome 或 Edge。"),
    CODEC: t("Cannot decode this video. Try H.264 MP4 in desktop Chrome or Edge.", "浏览器无法解码。请在桌面 Chrome 或 Edge 使用 H.264 MP4。"),
    SIZE: t("Video dimensions change within a clip.", "同一段视频内的尺寸发生了变化。"),
    LIMIT: t("This set exceeds 120,000 frames. Try a smaller project.", "视频总帧数超过 12 万帧，请减少素材。"),
    COUNT: t("Choose one export and 1 to 128 sources.", "请选择一条成片和 1 至 128 份原素材。"),
    DUPLICATE: t("Each file needs a unique name, including the export.", "每个文件的名字都应不同，包括成片。"),
    NAME: t("Use filenames up to 255 characters without colons, path separators or control characters.",
      "文件名请控制在 255 字符以内，去除冒号、路径分隔符和控制字符。"),
    PORTRAIT: t("Select a 9:16 finished video for landscape recovery.", "找回横屏时，请选择 9:16 的竖屏成片。"),
    WIDE: t("Landscape recovery needs 16:9 original takes.", "找回横屏时，所有原素材都应是 16:9 横屏视频。"),
    MOTION_LIMIT: t("Use an edit up to 30 seconds and a smaller set of takes. Tracking stores up to 48 MiB of frame samples.",
      "请用不超过 30 秒的成片，并减少原片总时长。移动取景的帧采样缓存最多为 48 MiB。"),
    MOTION_FORMAT: t("For moving crops, use 8-bit 4:2:0 MP4s at the same 23.976, 24, 25, 29.97 or 30 fps. Edit sizes are 360×640, 720×1280 or 1080×1920. Use one take size throughout (1280×720, 1920×1080 or 3840×2160).",
      "移动取景需要 8 位 4:2:0 的 MP4，帧率统一为 23.976、24、25、29.97 或 30 fps。成片为 360×640、720×1280 或 1080×1920，原片统一为 1280×720、1920×1080 或 3840×2160。"),
    MIXED: t("The frame rates differ. Use one constant rate across all files.", "帧率不同。所有文件需要相同的固定帧率。"),
    SHORT: t("Each video needs at least three frames.", "每段视频至少需要三帧。"),
    PRESENTATION: t("Cannot read this video's playback range. Export the visible section as a new constant-rate MP4.",
      "无法确定这段视频的播放范围。请将需要的画面重新导出为固定帧率的 MP4。"),
    START: t("Video timestamps need to start at zero.", "视频时间戳应从零开始。"),
    RATE: t("Use a frame rate between 1 and 120 fps.", "请使用 1 至 120 fps 的视频。"),
    VFR: t("Uneven timestamps. Convert to a constant frame rate first.", "时间戳不均匀。请先转换为固定帧率。"),
    DATA: t("The recovered sequence failed its timing checks.", "重建结果未通过时间校验。"),
  };
  return reasons[code] || t("Could not read this file. Try H.264 MP4 in desktop Chrome or Edge.", "无法读取文件。请在桌面 Chrome 或 Edge 上试用 H.264 MP4。");
}

export function save(name: string, contents: BlobPart, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([contents], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
