# SpliceBack · 找回剪辑时间线

**剪辑工程丢了？** 只剩一条成片，也能把它拆回可以单独移动的镜头。还有原片时，SpliceBack 能逐段找到镜头来源，找回剪掉的画面。用桌面版 Chrome 或 Edge 就能操作，视频留在本机。

[**哪一个镜头先出场？ →**](https://spikeyang1030-maker.github.io/spliceback/start/#zh) 同一条十秒短片，试试四种开场。每一版都能下载 MP4 和对应的 Shotcut 工程。

[![夜景、雁群、车站、灯火，点击选择开场](docs/reveal/shots.jpg)](https://spikeyang1030-maker.github.io/spliceback/start/#zh)

[**用自己的视频 →**](https://spikeyang1030-maker.github.io/spliceback/local/#zh) · [下载离线编辑器](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip) · [English](README.md)

| 手里还剩什么 | 在浏览器里试试 |
| --- | --- |
| 一条 MP4 成片 | [让雁群先出场](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#zh)，直接生成静音 MP4。[下载示例工程](https://spikeyang1030-maker.github.io/spliceback/split/SpliceBack-shots.zip) |
| 一堆只有编号的文件 | [从四份视频里认出成片](https://spikeyang1030-maker.github.io/spliceback/find/#zh)，再重建时间线。 |
| 竖屏成片和横屏原片 | [拖出竖屏外的画面](https://spikeyang1030-maker.github.io/spliceback/reveal/#zh)，把剪点前的画面加回来。 |

**试着找回两秒钟。** [打开被剪掉的这一帧](https://spikeyang1030-maker.github.io/spliceback/reveal/?f=55&source=4#zh)。雁群镜头从原片第 52 帧开始，链接停在第 4 帧。用桌面版 Chrome 或 Edge 点「在开头加回 48 帧」，编辑器会从原片重新找回剪点。再点「生成静音 MP4」，10 秒的短片就变成了 12 秒。

[下载样片、原片和两份可编辑的 Shotcut 工程](https://spikeyang1030-maker.github.io/spliceback/reveal/SpliceBack-timeline.zip)（7.1 MiB）。解压后直接打开 `portrait.mlt` 或 `wide.mlt`，两个工程使用相同的四个镜头。

[![竖屏成片、带取景框的横屏原片，以及找回的四段剪辑](docs/landscape-zh.jpg)](https://spikeyang1030-maker.github.io/spliceback/reveal/#zh)

[**下载最新正式版**](https://github.com/spikeyang1030-maker/spliceback/releases/latest)　用自己的素材选 `SpliceBack-Local.zip`。0.7.0 的离线示例有三种，单条成片选 `Split`，从一组编号文件里找成片选 `Find`，从竖屏成片找回横屏选 `Wide`。[查看混合 SDR 素材的导出方式和限制](docs/cut.md#colour-in-mp4-exports)

<details>
<summary>更多玩法与支持范围 · 重新取景、移动跟踪、4K 和缺失素材</summary>

要实际运行恢复过程，请用桌面版 Chrome 或 Edge 打开[桌面示例](https://spikeyang1030-maker.github.io/spliceback/wide/#zh)，点时间线上的第 **02** 段。点「制作横屏 MP4」再点「生成静音 MP4」，就能把四个镜头一起导成横屏短片。

**[换另一只雁当主角 →](https://spikeyang1030-maker.github.io/spliceback/wide/?reframe=1#zh)** 用电脑上的 Chrome 或 Edge 打开，点「试试右边的雁」，拖动进度条。也可以自己点选横屏画面里的主体，换一帧再点一次，镜头就会移动。生成静音竖屏 MP4，或选整片下载可编辑的 Shotcut 工程。新取景只在弹窗中保留，关闭前请先导出。[操作截图](docs/reframe-zh.png) · [原理和实测](docs/landscape.md#reframe-a-shot-in-the-browser)

**[打开编辑器实际导出的互动对照 →](https://spikeyang1030-maker.github.io/spliceback/compare/#zh)** 从第 02 段开始拖动画面，也可以下载这份 HTML，断网逐帧对照。用自己的素材时，在当前网页版复核镜头，点「导出互动对照」→「生成本机预览」。离线 HTML 含裁掉的画面，分享前请检查完整横屏。[查看限制与复现步骤](docs/landscape.md#make-your-own-interactive-comparison)

也可以[直接找回自己的横屏画面](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#zh)，放入自己的 9:16 成片和 16:9 横屏原片。第一遍会为每段镜头寻找固定取景位置，须保留原片全高。横屏两侧来自原始录像，只有竖屏文件时无法恢复。所有计算在本机完成。[原理、实测范围和素材来源](docs/landscape.md)

**想让镜头跟着另一只大雁走？** [下载 Shotcut 工程和三份横屏原片](https://spikeyang1030-maker.github.io/spliceback/wide/SpliceBack-portrait.zip)（6.1 MiB）。解压后打开 `portrait.mlt`，点击 **V1 轨道头**，在「滤镜 → 大小、位置和旋转」里查看第二段的关键帧。十秒钟的四段移动取景只用了 38 个位置关键帧，工程里没有竖屏成片。用自己的素材时，在桌面剪辑器里选择「导出时间线 → Shotcut · 可编辑的竖屏取景」。

**原片是 4K？** 请用[桌面预览版](https://spikeyang1030-maker.github.io/spliceback/local/?portrait=1#zh)或上方的离线编辑器。关联全部镜头后，可以直接导出 3840×2160 的完整横屏画面，最长 30 秒，最高 30 fps。[测试方法与限制](docs/landscape.md#work-with-4k-originals)

**镜头里的取景框一直在移动？** [打开移动取景示例](https://spikeyang1030-maker.github.io/spliceback/wide/?track=1#zh)，选第二段拖动滑块，核对绿框和竖屏画面是否同步。勾选想恢复的片段，再点「补入勾选片段」。想保留手动切点，可勾选「保留原切点和候选」。换成自己的素材后，即使第一遍一个镜头也没找到，仍可点「查找移动取景」。原片已经全部找对但绿框没跟上时，点「复核取景框」。手机视频按播放时的方向计算尺寸，支持 90°、180° 和 270° 旋转标记。成片最长 30 秒，可用 360×640、720×1280 或 1080×1920。横屏原片统一用 720p、1080p 或 4K（3840×2160），全部视频使用同一帧率的 MP4，支持 23.976、24、25、29.97 或 30 fps。[使用限制](docs/landscape.md#follow-a-moving-crop)

**缺了一份原片怎么办？** 在桌面示例里点「试试缺少雁群原片」→「横屏粗剪」。找到原片的 177 帧恢复横屏，剩余 63 帧沿用竖屏成片，居中显示、两侧留黑。可以下载静音 MP4 或 Shotcut 工程。[原片后来找到了？试试只补回这 63 帧 →](https://spikeyang1030-maker.github.io/spliceback/wide/?find=geese#zh)

</details>

## 把剪掉的声音加回来

[**把剪掉的两秒加回来 →**](https://spikeyang1030-maker.github.io/spliceback/cut/sound/) · [18 秒演示](https://spikeyang1030-maker.github.io/spliceback/clips/#zh) · [实拍练习，约 15 MB](https://spikeyang1030-maker.github.io/spliceback/cut/camera/)

打开有声示例。点扬声器，再点「**加回两秒**」。小车驶上桥时能听到两声喇叭，原来它们藏在起点之前的 48 帧里。[开声对比两版](https://spikeyang1030-maker.github.io/spliceback/recut/)

点「**生成原声 MP4**」，就能在本机保存完整的 12 秒短片。浏览器需要支持 H.264 和 AAC 编码。也可以生成静音版，或点「导出剪辑工程」并勾选「使用原片同期声」，在 Shotcut 里继续剪。示例音效由程序合成。

[![找回灯塔镜头，把起点提前 48 帧并导出带原声的十二秒短片](docs/cut.png)](https://spikeyang1030-maker.github.io/spliceback/cut/sound/)

[SpliceBack 0.7.0](docs/cut.md) 适合原速、直切的短片。点「复核时间线」检查每段来自哪里，选好原片后点「改剪」就能回来，无需重选视频。点「保存进度」可把复核决定和修剪记录存成 [JSON 文件](docs/session.md)。

[下载离线版](https://github.com/spikeyang1030-maker/spliceback/releases/latest) · [复核时间线](https://spikeyang1030-maker.github.io/spliceback/) · [对比低清成片与原片](https://spikeyang1030-maker.github.io/spliceback/restore/)

想试实拍素材，可以[把雁群过马路的镜头加长两秒](https://spikeyang1030-maker.github.io/spliceback/cut/camera/)。这组三份原片没有声音，点「生成静音 MP4」即可导出 720p 版本。[雁群画面由 Packer1028 拍摄，查看全部实拍来源](docs/camera-credits.txt)。

**播客的声音剪好了，视频还没剪？** [试试用成品 MP3 或 WAV 找回画面剪点 →](https://spikeyang1030-maker.github.io/spliceback/audio/) 这是单独的实验版，文件留在本机。

## 在原片里找到消失的 48 帧

[![成片停在海边，右侧原素材回到了入点前两秒](docs/before-cut.png)](https://spikeyang1030-maker.github.io/spliceback/)

打开[复核页](https://spikeyang1030-maker.github.io/spliceback/)，选中时间线上的 **05 号镜头**，点击右侧的 **查看入点前画面**。左侧的成片停在原地，右侧的车回到了两秒前。这 48 帧画面在成片中一次都没出现过。

示例包含三份原素材和一条重新编码的成片。浏览器打开后会现场计算。用于验收的[剪辑清单](demo/manifest.json)没有打包进网页。

**想按原时长保留成片配乐？** 点左侧预览下方的扬声器，再点播放。灯塔出现时，[原创配乐《Last Light》](demo/score.py)落在最后一个和弦上。这段配乐只存在于成片中。导出 MLT 或 OTIO 时，勾选「保留成片的声音」，即可把它放在单独的 A1 音轨。

[下载完整示例工程](https://github.com/spikeyang1030-maker/spliceback/releases/latest/download/SpliceBack-example.zip)并解压。我们用 Shotcut 自带的 MLT 引擎，在没有成片文件的目录里渲染了重建工程。把最后一段向前拉长两秒后，视频从 240 帧变成 288 帧，逐帧检查全部对应到预期的原始位置。[复现实验](docs/export.md#render-the-mlt-project)

打开 `road-trip.mlt` 可查看纯画面版，打开 `road-trip-mix.mlt` 可保留配乐。两版均有对应的 OTIO 文件。请将工程和素材放在一起。

## 按成品音频剪视频

录完访谈，已经在音频软件里删了停顿和口误。现在要发布视频，原录像该从哪里下剪？

[在线试用](https://spikeyang1030-maker.github.io/spliceback/audio/) · [下载声音实验版](https://spikeyang1030-maker.github.io/spliceback/audio/SpliceBack-Audio.zip) · [中英文朗读实测](docs/voice-tests.md)

1. 点示例第 **02** 段。成品音频的第 1.75 秒，对应原录像的第 2.33 秒。下方的色块连起了两个位置。
2. 用自己的素材时，选择一条带 AAC-LC 原声的固定帧率 MP4 或 MOV，再选同一场录音剪成的 MP3 或 PCM WAV。每份限一小时，声音限单声道或双声道。建议使用桌面 Chrome 或 Edge。
3. 点波形试听，用左右键逐帧。画面缺失时，波形上方会显示空白处数和总时长。点「最长空白」定位最大的一段，再点「下一处空白」逐处检查。选中片段后可以调整画面起点、拆分或留空。
4. 导出的 `short.mlt` 和两份原文件放在同一文件夹，在 Shotcut 继续编辑。没有确认的画面会留空，声音一直播放。网页不会保存修改，也不能导回 MLT。[看两版 Shotcut 拆开、保存、重开后的时间线](docs/audio.md#split-the-recovered-video-in-shotcut)

给三段中英文朗读各做 43 个随机剪点，导出 MP3 后测试，分别有 41、42、43 个剪点在一帧内对上。第三段录音在开发初期没用过。即使这一段剪点全对，仍多出了 2 段，28 帧留空，2 帧超出容差。多人抢话、重复内容、配乐和变速都可能导致错配。导出后请逐段检查。这一版还没有验证多人访谈。

## 成片只剩一份低清预览

[拖动分界线看上海夜景](https://spikeyang1030-maker.github.io/spliceback/restore/)。左边是 360p 成片，右边是按同样的剪辑顺序取回原素材后，用 MLT 工程重新渲染的 720p 画面。细节来自手里已有的原片。页面挑了三个匹配成功的例子。

解压示例包后，选 `proxy.mp4` 作为成片，只选 `mesa.mp4`、`alpine.mp4` 和 `moonrise.mp4` 作为原素材。重建后导出 Shotcut / MLT，勾选「按原素材分辨率建工程」，即可和包里的 `restored.mlt` 对照。已链接的原片须具有相同的更高分辨率，宽高比与成片一致。沿用成片的片段仍然是低清画面，导出时能看到具体帧数和时长。XML 需要全部镜头都已链接才提供该选项。

## 用自己的视频

**只剩一条视频？** [打开十秒样片](https://spikeyang1030-maker.github.io/spliceback/split/#zh)，或把自己的成片拖到「整组视频一起选」区域。查看剪点两侧的画面。绿色标记会将镜头切开，橙色位置需要手动确认。点「重排镜头」，把第二个镜头拖到最左边，再点「生成静音 MP4」。想接着剪，可以下载工程，和原视频放在同一个文件夹。这个模式只能使用成片里仍有的画面。[实测结果、失败案例和导出格式](docs/split.md)

**[换台电脑接着剪 · 功能预览 →](https://spikeyang1030-maker.github.io/spliceback/resume/?order=1#zh)** 将雁群移到开头，点「保存剪点和顺序」。这次改剪的进度文件只有 258 字节。重开同一示例后点「载入进度」，选回 JSON 就能继续。用自己的视频时，请保留原视频，下次先检测同一条视频的剪点，再载入 JSON。这个功能在预览版和当前源码中提供。[进度文件说明](docs/split.md#resume-a-single-video-edit)

[![从一条成片拆出四个镜头，把雁群移到开头，播放并下载新顺序](docs/order-zh.jpg)](https://spikeyang1030-maker.github.io/spliceback/split/?order=1#zh)

**文件名都是编号，哪一份才是成片？** [用四个视频试一下](https://spikeyang1030-maker.github.io/spliceback/find/#zh)。点击预览下的文件名，检查成片里的对应画面。核对后点「重建时间线」。用自己的素材时，在当前预览版点「整组视频一起选」。可以手动改选，证据不足时由你指定。若只有一份竖屏视频，其余都是 16:9 原片，工具会先按尺寸推荐并提供横屏恢复选项。[测试结果与适用范围](docs/discovery.md)

用桌面版 Chrome 或 Edge [打开剪辑器](https://spikeyang1030-maker.github.io/spliceback/local/#zh)。离线使用可[下载压缩包](https://spikeyang1030-maker.github.io/spliceback/local/SpliceBack-Local.zip)（约 350 kB），解压后双击 `SpliceBack-Local.html`。里面没有样片，打开前就可以断网。

1. 已知哪份是成片时，可以跳过识别，分别放入成片和原素材。素材顺序随意，文件名需要互不相同。若成片由 16:9 原片裁成 9:16，勾选「从竖屏成片找回横屏画面」。
   点「检查素材」可以在解码前查看每个文件的显示尺寸和帧率。直接点「重建时间线」也会先检查新选的文件。比如成片是 29.97 帧，混进来的 25 帧和 30 帧原片都会排到前面。可以从列表移除、撤销移除，也可以保留选择继续尝试。磁盘上的文件不变。短片可能符合多种帧率，选项有冲突时由你决定保留哪些。
2. 点击「重建时间线」，选择镜头对比两侧画面。空格播放，左右方向键逐帧移动，按住 Shift 加左右方向键切换镜头。右侧滑块能独立查看原素材。
3. 点「下一处待确认」或「复核」。拖动滑块同步对比两段画面，点「画面差异」查看不同之处。可以手动指定原素材和入点，在播放头处切开镜头，并撤销最近 50 次改动。
   在线复核页会参考[整段画面的运动给候选位置排序](docs/long-edit.md#which-suggestion-comes-first)。百分比只表示画面相似度。还有多段待复核时，点「应用并继续」确认当前这一段并跳到下一段。
   如需保留这段成片，选择「沿用成片」并点「应用到该镜头」。该段不再待确认，之后仍可点「复核」改用原素材。
4. 点「保存进度」下载项目文件。下次在首页点「打开保存的项目」，重新选入该文件和全部视频，无需再次匹配。项目文件不含视频和撤销历史。内置示例的项目需打开对应的示例版，或自行提供那组视频。[项目文件说明](docs/session.md)
5. 如需原时长，点「导出时间线」。缺失或未确认的片段会保留对应的成片画面。相似度只表示画面有多接近，请在交付前检查每个切点。
6. 每段都指定原片后，点「改剪」调整镜头时长。此处的「导出剪辑工程」使用改剪后的时长。

| 格式 | 用途 |
| --- | --- |
| OpenTimelineIO | 保存镜头顺序、源文件位置、起止帧和匹配信息 |
| Shotcut / MLT | 保存视频轨道和原素材的完整可用范围，支持继续修剪 |
| Final Cut Pro 7 XML | 供支持旧版 `xmeml` 的剪辑软件导入，与新版 FCPXML 格式不同 |
| CSV | 逐镜头核对剪辑记录。帧号从零开始，出点不包含该帧 |

工程文件只记录媒体位置。建议把所有视频放在同一文件夹，导出前输入文件夹绝对路径。留空时会使用相对路径，部分软件需要手动重新链接。

**可以在 Shotcut 里接着剪吗？** [查看操作实测](docs/export.md#split-save-and-reopen-in-shotcut)。解压示例包，复制一份 `restored.mlt` 放在原目录，用 Shotcut 打开副本。选中 V1，定位到第 1 秒，按 S 切开画面并保存。退出再打开，在第 9 秒再切一次。原来的 5 段画面会变成 7 段，A1 配乐仍是一整条。我们在 Linux 的 Shotcut 图形界面里实际执行了这些步骤。

OTIO 和 FCP 7 XML 已用独立读取器验证。Premiere Pro 和达芬奇的实际导入仍待验证。[导出说明](docs/export.md)

## 能恢复到什么程度

适合**相同固定帧率、原速播放、直接切换镜头的单视频轨道**。支持乱序、重复使用素材和同一文件内部跳剪。各视频的时间戳需要从零开始。浏览器需能解码对应的 MP4、MOV 或 WebM 文件，优先尝试 H.264 MP4。

有些手机裁短视频后，MP4 或 MOV 文件里还保留着剪掉的画面。重建和重开项目时，SpliceBack 会读取文件指定的播放范围，支持从整帧开始和结束的单段原速视频。遇到多段拼接、空白或变速的播放指令，请先将可见画面导出为新的固定帧率 MP4。如果旧项目把隐藏帧也算进了时间线，请用原视频重新生成时间线。

浏览器可以按原片尺寸生成 MP4。预览版支持[用 4K 原片找回横屏](docs/landscape.md#work-with-4k-originals)，用到的原片须统一为 3840×2160，最长 30 秒，最高 30 fps，浏览器需支持该尺寸的 H.264 编码。重新取景的竖屏 MP4 保持成片尺寸，最高 1080×1920。其他横屏输出支持同尺寸、宽高为偶数且像素总数不超过 1920×1080 的原片，最长 120 秒，最多 7200 帧，最高 60 fps。若需要同期声，每段用到的原片须有一条与画面对齐的单声道或立体声 AAC-LC 音轨，采样率为 44.1 或 48 kHz。[生成原声 MP4 的测试](docs/cut.md#export-a-movie-with-take-audio)

如需按原时长保留成片配乐，成片须为普通非分片 MP4 或 MOV，只有一条与画面同步、连续的单声道或立体声 AAC-LC 音轨，采样率为 44.1 或 48 kHz。MLT 和 OTIO 会引用成片中的整段声音，请保留成片文件。试听和导出分别控制，默认关闭。重新剪辑后请复核声画同步。[声音测试](docs/export.md#keep-the-finished-mix)

上限为 128 份原素材。成片与素材合计最多 12 万帧，按每秒 24 帧计算约为 83 分钟。无法分离人声和配乐，也不能还原字幕轨、转场、变速、特效和多轨结构。大幅裁切、调色、静止画面和一两帧的插入镜头可能无法准确判断。

我们先用 9 段实拍素材调试，再固定匹配规则，把这 9 段素材重新随机剪成一条 3 分钟、72 个镜头的成片。720p 版有 **63 个镜头**的原文件、起始帧和两端剪点完全正确，360p 版为 **42 个**。两版都找到了全部 71 个真实剪点，但也分别多切了 2 处和 11 处。这次调整减少了重复运动带来的误配，同时让短片测试中的更多片段需要人工确认。请逐段检查。

[**哪一帧被剪掉了？**](https://spikeyang1030-maker.github.io/spliceback/jumps/#zh) 用 6.7 秒的实拍片段现场比较两版算法。

**0.6.0 新增[单帧跳切检查](docs/jumps.md)**　用相同的九条素材重新剪两部 720p 短片，144 个镜头中，完整接对的从 0.5.0 的 81 个增加到 112 个。误连从 150 帧降到 1 帧。仍有 1,230 帧需要确认，分布在 28 段里，比原来多 10 段。这项检查要求成片和素材分辨率相同。

[**钟摆这里跳了一帧吗？**](https://spikeyang1030-maker.github.io/spliceback/join/#zh) 在预览版点「一起复核」，对照原片逐帧检查切点，再试着把镜头加长两秒。用同一批素材新剪的三条 360p 成片中，测试脚本逐组确认全部 8 条建议后，多接对了 755 帧。原有的 119 帧误连仍需另行校正。[查看测试过程与局限](docs/joins.md)

[三分钟实拍测试](docs/long-edit.md) · [短片回归测试](docs/validation.md) · [调试素材与局限](docs/field.md) · [匹配算法](docs/matching.md) · [原创样片制作方法](demo/README.md)

## 隐私和开发

离线版是一个 HTML 文件，内含程序、示例、第三方许可和解码所需的 JavaScript。可以断网双击运行。没有账号、模型或服务器依赖。视频只在本机处理，刷新会清空当前工作。在线版首次打开时从 GitHub Pages 下载同一份页面。

本地构建使用 Node.js 24 和 npm。浏览器测试另需安装 Google Chrome。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run build
node scripts/verify_local.mjs
npm run test:browser
```

安装依赖后，运行 `npm run build -- --local-only` 即可生成不含样片的 `dist/SpliceBack-Local.html` 和离线压缩包，全程无需读取任何视频。完整构建另含示例版 `dist/SpliceBack.html`，也可用 `npm run dev` 在本机打开。

项目由账号所有者授权和指导，OpenAI Codex 完成主要实现、测试、说明文档和原创样片。[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY.md)
