<!-- snapshot: https://locsic.com/thinking/fsd-v15-reality-view/
     fetched: 2026-12-08 (KST)
     status: 200 text/html; charset=utf-8
     title: Locsic, 'Tesla FSD v15 Reality View: A Technical Breakdown' (EN), 2026-11-24 -->

<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="applicable-device" content="pc,mobile" />
  <title>Tesla FSD v15 Reality View: A Technical Breakdown — Locsic</title>
  <meta name="description" content="Tesla&#039;s FSD v15 Reality View reuses recent visual features from the driving stack: a separate model of roughly 1 billion parameters turns a noised version…" />
  <meta name="robots" content="max-image-preview:large" />
  <meta property="og:title" content="Tesla FSD v15 Reality View: A Technical Breakdown — Locsic" />
  <meta property="og:description" content="Tesla&#039;s FSD v15 Reality View reuses recent visual features from the driving stack: a separate model of roughly 1 billion parameters turns a noised version…" />
  <meta property="og:type" content="article" />
  <meta property="og:url" content="https://locsic.com/thinking/fsd-v15-reality-view/" />
  <meta property="og:image" content="https://locsic.com/media/articles/fsd-v15-reality-view/en-cover-site.png" />
  <meta property="og:site_name" content="Locsic" />
  <meta property="og:locale" content="en_US" />
  <meta property="og:locale:alternate" content="zh_CN" />
  <meta property="article:tag" content="AI" />
  <meta property="article:tag" content="autonomous-driving" />
  <meta property="article:tag" content="hardware" />
  <meta property="article:tag" content="AI Infrastructure Rebuild" />
  <meta property="article:tag" content="Infrastructure" />
  <meta property="article:tag" content="Supernode" />
  <meta property="article:tag" content="Rubin" />
  <meta property="article:tag" content="UnifiedBus" />
  <meta property="article:tag" content="CPO" />
  <meta property="article:tag" content="Networking" />
  <meta property="article:tag" content="Inference" />
  <meta property="article:tag" content="Datacenter" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="Tesla FSD v15 Reality View: A Technical Breakdown — Locsic" />
  <meta name="twitter:description" content="Tesla&#039;s FSD v15 Reality View reuses recent visual features from the driving stack: a separate model of roughly 1 billion parameters turns a noised version…" />
  <meta name="twitter:image" content="https://locsic.com/media/articles/fsd-v15-reality-view/en-cover-site.png" />
  <meta name="theme-color" content="#fafaf8" />
  <link rel="canonical" href="https://locsic.com/thinking/fsd-v15-reality-view/" />
  <link rel="alternate" hreflang="en" href="https://locsic.com/thinking/fsd-v15-reality-view/" />
  <link rel="alternate" hreflang="zh-CN" href="https://locsic.com/zh/thinking/fsd-v15-reality-view/" />
  <link rel="alternate" hreflang="x-default" href="https://locsic.com/thinking/fsd-v15-reality-view/" />
  <link rel="icon" href="/logo.png" type="image/png" />
  <link rel="apple-touch-icon" href="/logo.png" />
  <link rel="manifest" href="/site.webmanifest" />
  <link rel="alternate" type="application/atom+xml" title="Locsic Thinking" href="/feed.xml" />
  <link rel="stylesheet" href="/assets/public.css?v=20261201-publish-receipt" />
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Article","mainEntityOfPage":{"@type":"WebPage","@id":"https://locsic.com/thinking/fsd-v15-reality-view/"},"headline":"Tesla FSD v15 Reality View: A Technical Breakdown","description":"Tesla's FSD v15 Reality View reuses recent visual features from the driving stack: a separate model of roughly 1 billion parameters turns a noised version…","image":["https://locsic.com/media/articles/fsd-v15-reality-view/en-cover-site.png","https://locsic.com/media/articles/fsd-v15-reality-view/en-prod-fig-cover.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/en-fig1-display-link-r2.png","https://locsic.com/media/articles/fsd-v15-reality-view/en-prod-fig-arrow.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/en-fig2-gen-loop-r2.png","https://locsic.com/media/articles/fsd-v15-reality-view/en-fig3-cadence-r2.png","https://locsic.com/media/articles/fsd-v15-reality-view/cmp-drivinggaussian.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/cmp-gaia2.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/cmp-bmw.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/cmp-waymo.png","https://locsic.com/media/articles/fsd-v15-reality-view/cmp-tesla.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/en-fig4-viewpoint-r2.png","https://locsic.com/media/articles/fsd-v15-reality-view/en-fig5-tapflow-r2.png","https://locsic.com/media/articles/fsd-v15-reality-view/park-01-select.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/park-02-start.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/park-03-entry.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/park-04-end.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/cmp-xpeng.jpg","https://locsic.com/media/articles/fsd-v15-reality-view/fog-clip.jpg"],"inLanguage":"en","keywords":"AI, autonomous-driving, hardware, AI Infrastructure Rebuild, Infrastructure, Supernode, Rubin, UnifiedBus, CPO, Networking, Inference, Datacenter","articleSection":"Thinking","about":[{"@type":"Thing","name":"AI Infrastructure Rebuild","url":"https://locsic.com/observe/ai-infrastructure-rebuild/"}],"isPartOf":{"@id":"https://locsic.com/#website"},"license":"https://creativecommons.org/licenses/by-nc-nd/4.0/","copyrightHolder":{"@type":"Person","@id":"https://locsic.com/#phoenix-lee","name":"Phoenix Lee","url":"https://locsic.com/contact/","sameAs":["https://www.linkedin.com/in/locsic"]},"copyrightYear":2026,"url":"https://locsic.com/thinking/fsd-v15-reality-view/","datePublished":"2026-11-24T09:22:15.632Z","dateModified":"2026-11-28T05:32:50.174Z","author":{"@type":"Person","@id":"https://locsic.com/#phoenix-lee","name":"Phoenix Lee","url":"https://locsic.com/contact/","sameAs":["https://www.linkedin.com/in/locsic"]},"publisher":{"@type":"Organization","@id":"https://locsic.com/#locsic","name":"Locsic","url":"https://locsic.com","logo":{"@type":"ImageObject","url":"https://locsic.com/logo.png"},"founder":{"@id":"https://locsic.com/#phoenix-lee"}}}</script>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Home","item":"https://locsic.com/"},{"@type":"ListItem","position":2,"name":"Thinking","item":"https://locsic.com/thinking/"},{"@type":"ListItem","position":3,"name":"Tesla FSD v15 Reality View: A Technical Breakdown","item":"https://locsic.com/thinking/fsd-v15-reality-view/"}]}</script>
  
<script src="/assets/atrium/public.js?v=atrium-20261109-paper" defer></script><link rel="stylesheet" href="/assets/atrium/public.css?v=atrium-20261109-paper"></head>
<body data-page="article">
  <div class="page" id="top">
    <div class="browser-bar" aria-hidden="true">
      <div class="traffic"><span></span><span></span><span></span></div>
      <div class="url">locsic.com/thinking/fsd-v15-reality-view/</div>
    </div>

    <main class="site">
      <header class="nav">
        <a class="brand" href="/"><img class="brand-mark atrium-brand-mark" src="/assets/atrium/nav-mark-64.webp" alt="Locsic" srcset="/assets/atrium/nav-mark-64.webp 1x, /assets/atrium/nav-mark-112.webp 2x, /assets/atrium/nav-mark-160.webp 3x" width="64" height="64"><span class="brand-text">locsic.com</span></a>
        <div class="nav-right">
          <nav class="nav-links" aria-label="Primary navigation">
            <a href="/observe/" data-i18n="nav.observe">Observe</a>
            <a class="active" href="/thinking/" data-i18n="nav.thinking">Thinking</a>
            <a href="/work/" data-i18n="nav.work">Work</a>
            <a href="/method/" data-i18n="nav.method">Method</a>
            <a href="/contact/" data-i18n="nav.contact">Contact</a>
            <a href="/admin/" data-i18n="nav.admin">Console</a>
          </nav>
          <div class="lang-switch" aria-label="Language switch">
            <a href="/zh/thinking/fsd-v15-reality-view/" data-lang="zh" hreflang="zh-CN">CN</a>
            <a href="/thinking/fsd-v15-reality-view/" class="active" aria-current="page" data-lang="en" hreflang="en">EN</a>
          </div>
        </div>
      </header>

      <section class="detail-hero">
        <a class="detail-back" href="/thinking/">← Thinking</a>
        <span class="eyebrow js-detail-section">Thinking</span>
        <h1 class="detail-title js-detail-title">Tesla FSD v15 Reality View: A Technical Breakdown</h1>
        <p class="detail-summary js-detail-summary">Tesla&#039;s FSD v15 Reality View reuses recent visual features from the driving stack: a separate model of roughly 1 billion parameters turns a noised version of the previous segment into the next segment of video. Per Musk&#039;s disclosure, half an AI4 TRIP spreads each group&#039;s generation across four visual-update cycles and produces 8 frames, played back at 36 fps. This piece diagrams why that chain runs on the car, and in the night-rain, occlusion, and tap-to-park scenarios, separates which conclusions the footage supports from which still need measuring.</p>
        <div class="detail-meta js-detail-meta"><span>2026-11-24</span><span>Thinking</span><span>42 min read</span></div>
        
        <p class="detail-byline"><a href="/contact/" rel="author">Phoenix Lee</a> <span aria-hidden="true">/</span> <a href="/">Locsic.com</a></p>
        <nav class="detail-observe-topics" aria-label="Observe topics">
    <span class="detail-observe-heading">Observe topics</span>
    <a href="/observe/ai-infrastructure-rebuild/" data-observe-relation="primary">
      <span>Primary</span>
      <strong>AI Infrastructure Rebuild</strong>
    </a>
  </nav>
      </section>

      <section class="section">
        <div class="detail-layout">
          <article class="detail-article prose">
            <div class="js-article-body" data-server-rendered="true" data-article-language="en" data-publication-version="4ac941cb01e564f1abc25972909e2cc801ad023c71bfa2176cf4087414d4f06f"><figure class="detail-cover"><img src="/media/articles/fsd-v15-reality-view/en-cover-site.png" alt="Tesla FSD v15 Reality View: A Technical Breakdown" loading="lazy" width="3200" height="1280" decoding="async" srcset="/media/articles/fsd-v15-reality-view/image.locsic-9ddc633497cc8356-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-9ddc633497cc8356-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-9ddc633497cc8356-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-cover-site.png 3200w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /></figure><p><em>How the car display generates 36 fps of video, follows a road that keeps changing, and makes the car's intent legible.</em></p>
<blockquote>
<p><strong>Abstract</strong>: Tesla's FSD v15 Reality View reuses recent visual features from the driving stack: a separate model of roughly 1 billion parameters turns a noised version of the previous segment into the next segment of video. Per Musk's disclosure, half an AI4 TRIP spreads each group's generation across four visual-update cycles and produces 8 frames, played back at 36 fps. This piece diagrams why that chain runs on the car, and in the night-rain, occlusion, and tap-to-park scenarios, separates which conclusions the footage supports from which still need measuring.</p>
</blockquote>
<p>A car sits in a parking lot. The driver taps an empty spot on the screen, watches the system mark the target, and the car starts parking. The scene invites a game comparison: the viewpoint hangs above the car, and space looks directly manipulable. But an in-car display differs from a game in one fundamental way. A game engine holds a designed map; Reality View has to generate its picture from a real road that is changing and that gets occluded. The more the screen resembles live footage, the more the system owes the user a clear line between what was observed, what was inferred, and what is merely planned.</p>
<p>Tesla announced the FSD v15 rollout to the first users on November 21. The next day, Musk explained three key links in Reality View: where it takes its information from, how it joins one segment of video to the next, and how it keeps producing frames inside the budget of half an in-car accelerator. Following those three links is more reliable than inferring the underlying 3D technique from the picture alone. [1–3]</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-prod-fig-cover.jpg?locsic_rev=62c82300cc2a5f67" alt="Product image: the official Tesla v15 demo cover, showing the Reality View display. It illustrates the product form, not a test capture. [12a]" loading="lazy" decoding="async" width="1280" height="720" srcset="/media/articles/fsd-v15-reality-view/image.locsic-62c82300cc2a5f67-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-62c82300cc2a5f67-960.webp 960w, /media/articles/fsd-v15-reality-view/en-prod-fig-cover.jpg?locsic_rev=62c82300cc2a5f67 1280w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Product image: the official Tesla v15 demo cover, showing the Reality View display. It illustrates the product form, not a test capture. [12a]</figcaption></figure>
<h2 id="article-section-1">1　Display and Driving Share Visual Features</h2>
<p>The old visualization can be described as taking objects, lanes, or other explicit signals out of a model, then letting a graphics program arrange them into a picture. Each signal carries a clear meaning, but the picture is bounded by predefined classes and assets. The v15 release notes say Reality View replaces those explicit visualization signals with a single end-to-end display output; that does not mean the driving stack internally stops using any explicit state. Tesla also says the new visualization uses less total compute, but has published no retestable baseline, quality conditions, or measurement scope, so the saving relative to v14 cannot be quantified from it. [1–3]</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-fig1-display-link-r2.png?locsic_rev=cc8f572cdd8e293a" alt="Figure 1: the change in the display chain. The old chain is a conceptual summary; the shared input and two branches of the new chain come from Tesla's public statements." loading="lazy" decoding="async" width="2550" height="928" srcset="/media/articles/fsd-v15-reality-view/image.locsic-cc8f572cdd8e293a-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-cc8f572cdd8e293a-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-cc8f572cdd8e293a-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-fig1-display-link-r2.png?locsic_rev=cc8f572cdd8e293a 2550w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Figure 1: the change in the display chain. The old chain is a conceptual summary; the shared input and two branches of the new chain come from Tesla's public statements.</figcaption></figure>
<p>Per Musk's account, the recent feature sequence of the Universal Vision Encoder (UVE) feeds two paths: one into a roughly 3-billion-parameter driving-action model, the other into a roughly 1-billion-parameter display-generation model. Elluswamy described the link as "the same end-to-end driving model"; Musk later spelled out the split. Read together, what is shared is the visual input and its representation. There is no evidence that driving decisions are made by watching the screen's pixels, and the screen should not be treated as an auditable, item-by-item perception output. [2–3]</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-prod-fig-arrow.jpg?locsic_rev=b26386d8451af1f8" alt="Product image: the official demo at about 00:18, a blue arrow at an intersection marking a planned turn. Promotional footage, not usable for judging recognition accuracy or turn execution. [12a]" loading="lazy" decoding="async" width="1920" height="1080" srcset="/media/articles/fsd-v15-reality-view/image.locsic-b26386d8451af1f8-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-b26386d8451af1f8-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-b26386d8451af1f8-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-prod-fig-arrow.jpg?locsic_rev=b26386d8451af1f8 1920w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Product image: the official demo at about 00:18, a blue arrow at an intersection marking a planned turn. Promotional footage, not usable for judging recognition accuracy or turn execution. [12a]</figcaption></figure>
<h2 id="article-section-2">2　How the Next Segment of Video Is Generated</h2>
<p>Musk first mentioned that Tesla already runs a larger world model for making synthetic data; what ships in the car is a much smaller conditional Mean Flow model. The two serve different purposes: the former produces training data, the latter renders the on-screen picture while driving. Musk did not disclose whether the in-car version was distilled from the large one. [3]</p>
<p>The in-car model receives two things at once. The first is the previous segment of Reality View output: noise is added to it so it becomes the starting point for the next segment, rather than being replayed verbatim. The second is the recent UVE feature sequence: the changes the car's cameras saw over that window, encoded as the generation condition. A separate diffusion model of roughly 1 billion parameters denoises the noised input under those conditions and produces a new group of frames. That new group then becomes the input of the next round. [3]</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-fig2-gen-loop-r2.png?locsic_rev=10b1cd4c42ea9d6a" alt="Figure 2: the loop as disclosed by Musk. The previous segment, noised, is the starting point; recent UVE features are the condition; the model denoises and generates the next segment." loading="lazy" decoding="async" width="2550" height="913" srcset="/media/articles/fsd-v15-reality-view/image.locsic-10b1cd4c42ea9d6a-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-10b1cd4c42ea9d6a-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-10b1cd4c42ea9d6a-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-fig2-gen-loop-r2.png?locsic_rev=10b1cd4c42ea9d6a 2550w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Figure 2: the loop as disclosed by Musk. The previous segment, noised, is the starting point; recent UVE features are the condition; the model denoises and generates the next segment.</figcaption></figure>
<p>For a text example of the same distinction, <a href="/thinking/diffusion-vs-autoregressive/" rel="noopener noreferrer">Text Diffusion vs. Autoregressive</a> compares refining a group of tokens through denoising with generating one token at a time.</p>
<p>Consider a lead car braking suddenly. The previous segment leaves the model a continuous appearance of road and buildings; the recent features supply evidence of the lead car's changing position. Both are useful, and they can conflict: if new observations arrive late, the buildings still render coherently while the lead car's position lags. This is an example for understanding and testing the chain, not a failure measured on the production release.</p>
<p>Mean Flow is about how the denoising is done. Conventional multi-step sampling makes repeated small corrections along the generation path; the MeanFlow paper trains the model to learn the average change over an interval, aiming to cover it in fewer inference steps. The "flow" here is the change in denoising state, not the car moving. The paper demonstrated one-step generation, but Musk has not disclosed how many steps run in the car, or whether denoising happens in pixel or latent space. [3,5]</p>
<p>On lineage: AI Day 2021 and 2022 showed multi-camera unified representations and 3D occupancy, and Tesla has also shown Gaussian-splatting work for geometric reconstruction and simulation. That establishes the lineage; it does not license assigning an occupancy tensor or a 3DGS renderer to Reality View. What this round of disclosure actually makes clear is the conditional generation chain. [4,4a,4b]</p>
<h2 id="article-section-3">3　36 Frames per Second Is Not 28-Millisecond Freshness</h2>
<p>Musk gave three numbers: UVE features update at 18 Hz; about half an AI4 TRIP spreads each group's generation over 4 UVE cycles; each group yields 8 frames, generated at the display's interface resolution and output at 36 fps. 4 ÷ 18 and 8 ÷ 36 both come to about 222 ms, meaning the nominal cadence of generating one group exactly matches the cadence of playing one. Adjacent display frames sit about 27.8 ms apart; that is not end-to-end latency, and the 4 compute cycles are not 4 denoising steps. [3]</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-fig3-cadence-r2.png?locsic_rev=54916455ce730536" alt="Figure 3: converting between generation cadence and playback cadence. A comparison of cycles, not a measured timeline from capture to screen for one event." loading="lazy" decoding="async" width="2550" height="783" srcset="/media/articles/fsd-v15-reality-view/image.locsic-54916455ce730536-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-54916455ce730536-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-54916455ce730536-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-fig3-cadence-r2.png?locsic_rev=54916455ce730536 2550w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Figure 3: converting between generation cadence and playback cadence. A comparison of cycles, not a measured timeline from capture to screen for one event.</figcaption></figure>
<p>Frames can refresh often while the information inside them stays stale. Musk said compute limits already keep latency high, and proposed inserting updated UVE features at different layers of the diffusion transformer, so that later layers of a still-generating group can draw on observations more recent than when computation started. The ~35% figure is his estimate for that optimization, not a shipped result; the post gave no retestable absolute latency either. [3]</p>
<p>What scale is half a TRIP? Per SemiAnalysis's chip analysis, a TRIP has a 96×96 array of multiply-accumulate units at about 2.2 GHz. Counting multiply and add separately and halving: 96×96×2×2.2 GHz÷2, on the order of 20 TOPS INT8 peak. That sets a ruler for the hardware's scale, not the model's actual consumption. Quantization, utilization, and memory traffic are unpublished, so it cannot be divided by frame rate to get per-frame compute, nor used to rule out a class of generation methods. [3,14]</p>
<p>On the previous-generation HW3, compute is not the only threshold. SemiAnalysis estimates AI4's per-SoC memory bandwidth at about 224 GB/s, roughly 3.3× the previous generation. Beyond holding model weights, the car's computer must move recent visual features, keep video buffers, and leave headroom for driving; without a per-version resource profile, there is no telling which item hits its limit first. [14]</p>
<h2 id="article-section-4">4　Where the Field Actually Stands</h2>
<p>Separating what each line of work produces keeps datacenter reconstruction, driving simulation, and the center screen from being lumped into one product. The technical problem closest to Reality View is pixel generation from a novel view under real observation constraints; the product problem closest to it is presenting the vehicle's state and intent to a driver or passenger.</p>
<div class="markdown-table-wrap"><table>
<thead>
<tr>
<th>Line and representative work</th>
<th>The problem it solves</th>
<th>What it cannot prove</th>
</tr>
</thead>
<tbody>
<tr>
<td>NeRF / 3D Gaussian Splatting [6,6a]</td>
<td>NeRF learns a radiance field and samples along rays; 3DGS projects optimizable ellipsoids and blends them, rendering quickly after fitting.</td>
<td>Render frame rate on a fitted scene is not the cost of reconstructing, updating, and displaying while driving.</td>
</tr>
<tr>
<td>DrivingGaussian / Street Gaussians [7,7a]</td>
<td>Decompose static background from dynamic participants, then synthesize a novel ego view.</td>
<td>Research benchmarks are not evidence for the AI4 car; fast feed-forward research is not supervised production.</td>
</tr>
<tr>
<td>NVIDIA NuRec / Wayve GAIA-2 [8–9]</td>
<td>The former reconstructs simulation-ready scenes from sensor data; the latter generates driving scenarios conditioned on inputs, for counterfactuals and training evaluation.</td>
<td>The use is data and simulation; cloud throughput cannot be benchmarked against an in-car display.</td>
</tr>
<tr>
<td>Waymo rider UI / BMW Augmented View [10–11]</td>
<td>The former explains intent with abstract scenes; the latter overlays navigation prompts on the live camera feed.</td>
<td>Shows that legibility and trust can come from information design, not a rival pixel-reconstruction route.</td>
</tr>
<tr>
<td>Tesla Reality View [1–3]</td>
<td>An early production rollout that reuses driving visual features, generates live-style footage in the car, and carries part of the interaction.</td>
<td>Not a disclosed 3DGS deployment, and no benchmarked latency, geometric error, or failure rate to compare against.</td>
</tr>
</tbody>
</table></div>
<p>The comparison also surfaces a trade-off: the SR environment-simulation display in XPeng's production cars is likewise an interface organized from recognition results. [10a] When abstract graphics mark the object the car is yielding to, it is easier to read what the system cares about; realistic footage makes it easier to recognize where you are going. The two can be layered. The former layer most needs to express intent and uncertainty clearly; the latter most needs to stay spatiotemporally consistent with the real scene. Blending image quality and explanatory power into one metric makes it harder to tell where engineering effort should go.</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/cmp-drivinggaussian.jpg?locsic_rev=f4f13b79c294c5af" alt="DrivingGaussian: real-world reference and road reconstruction. Upper half of the original figure. Left column is the real reference, right is the reconstructed render; note the boxed vehicles and cones. [16]" loading="lazy" decoding="async" width="1900" height="1759" srcset="/media/articles/fsd-v15-reality-view/image.locsic-f4f13b79c294c5af-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-f4f13b79c294c5af-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-f4f13b79c294c5af-1440.webp 1440w, /media/articles/fsd-v15-reality-view/cmp-drivinggaussian.jpg?locsic_rev=f4f13b79c294c5af 1900w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>DrivingGaussian: real-world reference and road reconstruction. Upper half of the original figure. Left column is the real reference, right is the reconstructed render; note the boxed vehicles and cones. [16]</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/cmp-gaia2.jpg?locsic_rev=58dd325d2d9b9df0" alt="Wayve GAIA-2: the same scene under changed weather. Figure 6 of the report, multi-view video frames generated under conditions. For simulation, not live road footage. [17]" loading="lazy" decoding="async" width="1800" height="1082" srcset="/media/articles/fsd-v15-reality-view/image.locsic-58dd325d2d9b9df0-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-58dd325d2d9b9df0-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-58dd325d2d9b9df0-1440.webp 1440w, /media/articles/fsd-v15-reality-view/cmp-gaia2.jpg?locsic_rev=58dd325d2d9b9df0 1800w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Wayve GAIA-2: the same scene under changed weather. Figure 6 of the report, multi-view video frames generated under conditions. For simulation, not live road footage. [17]</figcaption></figure>
<h2 id="article-section-5">Side by Side　Four In-Car Displays</h2>
<p>Start with what each picture is made of. BMW keeps the camera feed as the base; Waymo and XPeng select the road elements that need explaining; Tesla generates a live-style exterior view. These are different display approaches, and driver-assistance capability cannot be ranked by how realistic the picture looks.</p>
<p>These come from different products and road conditions — not a same-road rendering comparison. Lines or arrows on screen indicate guidance or intent, not that the vehicle has executed anything.</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/cmp-bmw.jpg?locsic_rev=4857683251645dac" alt="A — BMW: prompts on top of live footage. The BMW iX display presses a white navigation arrow over the camera image and keeps the map. Source: BMW Group PressClub. [18]" loading="lazy" decoding="async" width="2249" height="1500" srcset="/media/articles/fsd-v15-reality-view/image.locsic-4857683251645dac-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-4857683251645dac-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-4857683251645dac-1440.webp 1440w, /media/articles/fsd-v15-reality-view/cmp-bmw.jpg?locsic_rev=4857683251645dac 2249w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>A — BMW: prompts on top of live footage. The BMW iX display presses a white navigation arrow over the camera image and keeps the map. Source: BMW Group PressClub. [18]</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/cmp-waymo.png?locsic_rev=ee4c18ac2bbe51c0" alt="B — Waymo: drawing the road as a rider-readable picture. The interface uses simplified vehicles and routes to explain &quot;waiting for the intersection to clear.&quot; Source: Waymo's official rider-screen example. [19]" loading="lazy" decoding="async" width="1280" height="800" srcset="/media/articles/fsd-v15-reality-view/image.locsic-ee4c18ac2bbe51c0-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-ee4c18ac2bbe51c0-960.webp 960w, /media/articles/fsd-v15-reality-view/cmp-waymo.png?locsic_rev=ee4c18ac2bbe51c0 1280w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>B — Waymo: drawing the road as a rider-readable picture. The interface uses simplified vehicles and routes to explain "waiting for the intersection to clear." Source: Waymo's official rider-screen example. [19]</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/cmp-xpeng.jpg?locsic_rev=fdd14fadf6a222bb" alt="C — XPeng SR 2.0: recognition results drawn onto the cluster and center screen. Outside the windshield is the real scene; on screen, a structured rendering of vehicles, lanes, and path. Source: XPeng official release. [15]" loading="lazy" decoding="async" width="480" height="270" /><figcaption>C — XPeng SR 2.0: recognition results drawn onto the cluster and center screen. Outside the windshield is the real scene; on screen, a structured rendering of vehicles, lanes, and path. Source: XPeng official release. [15]</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/cmp-tesla.jpg?locsic_rev=d12ebe20bf850313" alt="D — Tesla Reality View: a generated live-style exterior view. The center screen presents surrounding traffic from an exterior viewpoint, with a blue band marking the route. Source: Tesla official demo. [12a]" loading="lazy" decoding="async" width="1920" height="1080" srcset="/media/articles/fsd-v15-reality-view/image.locsic-d12ebe20bf850313-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-d12ebe20bf850313-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-d12ebe20bf850313-1440.webp 1440w, /media/articles/fsd-v15-reality-view/cmp-tesla.jpg?locsic_rev=d12ebe20bf850313 1920w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>D — Tesla Reality View: a generated live-style exterior view. The center screen presents surrounding traffic from an exterior viewpoint, with a blue band marking the route. Source: Tesla official demo. [12a]</figcaption></figure>
<h2 id="article-section-6">5　The Hardest Boundaries to Hold In-Car</h2>
<p>Unlike offline simulation, the car display must keep up with a road that is changing. First, temporal consistency: continuing from the previous segment reduces flicker, but can also carry its errors forward. Tests can log sudden events — a lead car cutting in, a pedestrian emerging from behind a truck, the ego car swerving — and compare when the outside scene changed against when the screen corrected.</p>
<p>Next, spatial consistency. Drawing the scene from a virtual rooftop viewpoint is not the same as adding another camera. The same object sits at different positions in different lenses (parallax), and surfaces no lens can see have no current pixel ground truth. What the screen shows may draw on earlier observations, or may be texture the model filled in from priors.</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-fig4-viewpoint-r2.png?locsic_rev=0b7e2bb28798bb8a" alt="Figure 4: from a virtual viewpoint, geometric and occlusion errors surface more easily; a conceptual sketch, not an actual camera-coverage diagram." loading="lazy" decoding="async" width="2550" height="885" srcset="/media/articles/fsd-v15-reality-view/image.locsic-0b7e2bb28798bb8a-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-0b7e2bb28798bb8a-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-0b7e2bb28798bb8a-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-fig4-viewpoint-r2.png?locsic_rev=0b7e2bb28798bb8a 2550w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Figure 4: from a virtual viewpoint, geometric and occlusion errors surface more easily; a conceptual sketch, not an actual camera-coverage diagram.</figcaption></figure>
<p>Calibration drift, body vibration, shutter skew, rain, and backlighting all amplify cross-view inconsistency. Lane lines and parking spots can be measured against reference geometry; small text, signal colors, and vehicles appearing from occlusion call for character-accuracy tests, state false-positive rates, and appearance-delay measurement. When the picture lacks evidence, the options include flagging staleness, reducing detail, or falling back to a schematic. Tesla has not published a production degradation strategy.</p>
<p>Finally, resource contention. A generative model with high average throughput does not guarantee controllable tail latency under shared load with driving. Validation should cover sustained heat, abnormal camera input, view switching, and generation backlogs, while watching the driving task's worst-case cycles. Architecturally, driving should win; display can drop frames, fall back to a schematic, or pause. These are acceptance recommendations, not claims about FSD's scheduling policy.</p>
<h2 id="article-section-7">Fog-Night Footage　Outside View and Generated Frame in One Shot</h2>
<p>This owner video captures the road beyond the windshield and the center screen in the same frame. It shows directly why a generated picture can read better, and why the screen cannot substitute for watching the road.</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/fog-clip.jpg?locsic_rev=399acb055f28d8d4" alt="Owner video at 00:05.2. Source: @hashemcreatedus. Uncropped; the window and the screen appear in the same capture. [12c] Upper, beyond the windshield: streetlights blooming in the fog, a physical STOP sign visible at right. Lower, the center screen: the main picture views the road from behind and above the car, building outlines and the route more prominent; a small camera window sits at upper right. The two views do not align pixel-by-pixel." loading="lazy" decoding="async" width="720" height="1280" srcset="/media/articles/fsd-v15-reality-view/image.locsic-399acb055f28d8d4-640.webp 640w, /media/articles/fsd-v15-reality-view/fog-clip.jpg?locsic_rev=399acb055f28d8d4 720w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Owner video at 00:05.2. Source: @hashemcreatedus. Uncropped; the window and the screen appear in the same capture. [12c] Upper, beyond the windshield: streetlights blooming in the fog, a physical STOP sign visible at right. Lower, the center screen: the main picture views the road from behind and above the car, building outlines and the route more prominent; a small camera window sits at upper right. The two views do not align pixel-by-pixel.</figcaption></figure>
<p>What this frame establishes: a generated picture can present the environment and route more legibly, but it need not reproduce true positions or detail. This one frame cannot support "seeing through fog," latency claims, or judgments that a target on screen was missed. To verify latency and geometry, use timestamped reference footage from a near-identical viewpoint and log, per target, when it first becomes visible outside, appears on screen, and stabilizes.</p>
<h2 id="article-section-8">6　The Screen Is Tappable; the Spot Still Needs Planning-Side Confirmation</h2>
<p>Once the screen accepts commands, geometric error is no longer just about drawing accurately. Tapping an image location is only the first step of the interaction. A 2D screen pixel is a ray through the virtual camera: it may correspond to road surface, a parking-spot line, a neighboring car, or even a region the picture filled in. A verifiable design maps the tap to candidate targets in the current scene, checks their semantics, coordinates, and validity, then hands them to planning and safety checks, and draws the target and the intended path. Path arrows and the parking box express the next intended step; they are not proof of arrival, and the demo should not be read as "tap anywhere on any road and the car will drive there." [1–2]</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/en-fig5-tapflow-r2.png?locsic_rev=9045ae5b33a49a6a" alt="Figure 5: a recommended division of responsibility from tap to parking request. Arrows mark a conceptual flow, not Tesla's published internal call graph." loading="lazy" decoding="async" width="2550" height="713" srcset="/media/articles/fsd-v15-reality-view/image.locsic-9045ae5b33a49a6a-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-9045ae5b33a49a6a-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-9045ae5b33a49a6a-1440.webp 1440w, /media/articles/fsd-v15-reality-view/en-fig5-tapflow-r2.png?locsic_rev=9045ae5b33a49a6a 2550w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>Figure 5: a recommended division of responsibility from tap to parking request. Arrows mark a conceptual flow, not Tesla's published internal call graph.</figcaption></figure>
<p>Of the first eight owner videos, four segments show best why picture quality and evidence are different things. In night rain, wet-road reflections look natural — but there is no synchronized outside view, so whether it matches the actual road cannot be verified. The busy-downtown segment shows dense traffic, but frame sampling cannot judge jitter or missed vehicles. A coherent dusk sky only says the appearance is natural. These three are early sampled observations, not independent retests.</p>
<p>The owner's parking video can be checked in three stages: selecting the spot, separately confirming start, and the car entering the parking maneuver. The fog-night video shows the outside view and the generated picture at once. The surrounding sections give stills from both clips; neither is a quantified test of latency or safety. [12b–12c]</p>
<p>What is worth finding next is not more beautiful footage, but screen and road on the same timeline. Small text that is hard to read: check character shapes and content. Vehicles appearing from occlusion: measure how late and how far off. Tap-to-park: log the moments of target confirmation, rejection, or execution. Those are what distinguish a screen that drew it wrong, one that lagged behind, and a recording that never resolved it.</p>
<p>Tesla's official figure for v15's handling of safety-critical scenes is 25×. The public material lacks a defined statistical basis, control samples, and independent verification to convert that into an accident rate, critical-intervention mileage, or "25× safer"; and Reality View's picture cannot vouch for the number. This piece covers the first FSD (Supervised) features, where the driver must keep supervising per product requirements. What follows is grounded in verifiable releases and comparable data on the same basis, and planned rollout dates are not treated as promises. [1,13]</p>
<h2 id="article-section-9">Parking Footage　Tap and Execution Are Two Steps</h2>
<p>The owner first taps a candidate spot already marked on screen, then separately taps start. The screen then switches to the top-down parking view, with the live camera window at upper right. What can be checked here is the order of the interaction, not the internal coordinate mapping or safety validation.</p>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/park-01-select.jpg?locsic_rev=42fb1784cb72f5e8" alt="① 00:02.4 — selecting a candidate spot. The spot arrow highlights and the display shows Autopark Ready; nothing is executing yet." loading="lazy" decoding="async" width="1600" height="900" srcset="/media/articles/fsd-v15-reality-view/image.locsic-42fb1784cb72f5e8-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-42fb1784cb72f5e8-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-42fb1784cb72f5e8-1440.webp 1440w, /media/articles/fsd-v15-reality-view/park-01-select.jpg?locsic_rev=42fb1784cb72f5e8 1600w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>① 00:02.4 — selecting a candidate spot. The spot arrow highlights and the display shows Autopark Ready; nothing is executing yet.</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/park-02-start.jpg?locsic_rev=0de832d00f53794e" alt="② 00:03.1 — a separate start. This frame shows the blue Start Self-Driving button; the owner taps it afterward." loading="lazy" decoding="async" width="1600" height="900" srcset="/media/articles/fsd-v15-reality-view/image.locsic-0de832d00f53794e-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-0de832d00f53794e-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-0de832d00f53794e-1440.webp 1440w, /media/articles/fsd-v15-reality-view/park-02-start.jpg?locsic_rev=0de832d00f53794e 1600w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>② 00:03.1 — a separate start. This frame shows the blue Start Self-Driving button; the owner taps it afterward.</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/park-03-entry.jpg?locsic_rev=97b487607944612c" alt="③ 00:10.0 — entering the maneuver. The display shows Parking; the top-down generated view and the small live camera window at upper right appear together." loading="lazy" decoding="async" width="1600" height="900" srcset="/media/articles/fsd-v15-reality-view/image.locsic-97b487607944612c-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-97b487607944612c-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-97b487607944612c-1440.webp 1440w, /media/articles/fsd-v15-reality-view/park-03-entry.jpg?locsic_rev=97b487607944612c 1600w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>③ 00:10.0 — entering the maneuver. The display shows Parking; the top-down generated view and the small live camera window at upper right appear together.</figcaption></figure>
<figure class="markdown-media markdown-media-image"><img src="/media/articles/fsd-v15-reality-view/park-04-end.jpg?locsic_rev=fee137e19cff8b5e" alt="④ 00:23.7 — still showing Parking at the end. The display reads 0 MPH, but the UI still shows Parking and reverse; the clip does not confirm a completed park." loading="lazy" decoding="async" width="1600" height="900" srcset="/media/articles/fsd-v15-reality-view/image.locsic-fee137e19cff8b5e-640.webp 640w, /media/articles/fsd-v15-reality-view/image.locsic-fee137e19cff8b5e-960.webp 960w, /media/articles/fsd-v15-reality-view/image.locsic-fee137e19cff8b5e-1440.webp 1440w, /media/articles/fsd-v15-reality-view/park-04-end.jpg?locsic_rev=fee137e19cff8b5e 1600w" sizes="(max-width: 820px) calc(100vw - 40px), (max-width: 1200px) 65vw, 900px" /><figcaption>④ 00:23.7 — still showing Parking at the end. The display reads 0 MPH, but the UI still shows Parking and reverse; the clip does not confirm a completed park.</figcaption></figure>
<h2 id="article-section-10">Closing　Making the Car Legible</h2>
<p>Reality View's value is not only that it looks more like the real road than the old interface, but that routes and parking targets land in a scene the user can recognize. That use matters more in a robotaxi: a passenger cannot ask the driver "why are you stopping here," so the interface must say whether the car is yielding or preparing to turn. The next thing worth watching is not how much further resolution can climb, but whether the screen lets passengers tell observation from plan, and whether it can say so clearly when information is stale or missing.</p>
<h2 id="article-section-11">Sources and Demonstrations</h2>
<p>1　Tesla / Tesla Super Intelligence　v15 launch and full release notes</p>
<p>2　Ashok Elluswamy　statements on Reality View's display and intent</p>
<p>3　Elon Musk　statements on the UVE split, conditional Mean Flow, and generation cadence</p>
<p>3a　readable archive of post 3</p>
<p>4　Tesla AI Day 2022　3D occupancy network demo</p>
<p>4a　Tesla AI Day 2021　multi-camera visual representation</p>
<p>4b　Tesla　geometric reconstruction and video simulation in the Scaled ML 2026 talk</p>
<p>5　Geng et al.　Mean Flows for One-step Generative Modeling</p>
<p>6　original NeRF and 3D Gaussian Splatting research</p>
<p>6a　Kerbl et al.　3D Gaussian splatting</p>
<p>7　DrivingGaussian　dynamic road-scene reconstruction</p>
<p>7a　Street Gaussians　static-dynamic decomposition</p>
<p>8　NVIDIA Omniverse NuRec　sensor reconstruction and simulation</p>
<p>9　Wayve GAIA-2　controllable driving-scene generation</p>
<p>10　Waymo　rider-facing in-car visualization</p>
<p>10a　XPeng　production-car SR driver-assistance environment-simulation display</p>
<p>11　BMW　official Augmented View description</p>
<p>12　Tesla　first rollout and product demonstrations</p>
<p>12a　Tesla　official Reality View video and cover</p>
<p>12b　owner komocode　tap-a-spot original post</p>
<p>12c　owner hashemcreatedus　dense-fog footage original post</p>
<p>13　Tesla　FSD Supervised usage documentation</p>
<p>14　SemiAnalysis　HW 4.0 chip architecture and memory bandwidth</p>
<p>15　XPeng official release　SR 2.0 production interface images</p>
<p>16　DrivingGaussian project originals　nuScenes real-vs-reconstruction comparison</p>
<p>17　Wayve GAIA-2 technical report　Figure 6 conditional-generation comparison</p>
<p>18　BMW Group PressClub　BMW iDrive Augmented View official photo P90424007</p>
<p>19　Waymo　official rider-screen intersection example</p>
</div>
            <aside class="detail-provenance js-article-provenance" aria-label="Source &amp; License">
              <header>
                <h2>Source &amp; License</h2>
                <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-ND 4.0 · attribution / non-commercial / no derivatives</a>
              </header>
              <dl>
                <div class="copy-row">
                  <dt>Canonical</dt>
                  <dd><button type="button" class="detail-provenance-copy" data-copy-value="https://locsic.com/thinking/fsd-v15-reality-view/" data-copy-label="Click to copy" data-copied-label="Copied">https://locsic.com/thinking/fsd-v15-reality-view/</button></dd>
                </div>
                <div class="copy-row">
                  <dt>Suggested citation</dt>
                  <dd><button type="button" class="detail-provenance-copy" data-copy-value="Phoenix Lee, &quot;Tesla FSD v15 Reality View: A Technical Breakdown&quot;, Locsic, 2026-11-24, https://locsic.com/thinking/fsd-v15-reality-view/" data-copy-label="Click to copy" data-copied-label="Copied">Phoenix Lee, &quot;Tesla FSD v15 Reality View: A Technical Breakdown&quot;, Locsic, 2026-11-24, https://locsic.com/thinking/fsd-v15-reality-view/</button></dd>
                </div>
                <div>
                  <dt>License</dt>
                  <dd><a href="https://creativecommons.org/licenses/by-nc-nd/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-ND 4.0 · credit required · no commercial use or derivatives</a></dd>
                </div>
                <div>
                  <dt>Follow</dt>
                  <dd><a class="detail-provenance-feed link-arrow" href="/feed.xml"><span>Thinking RSS</span><span aria-hidden="true">→</span></a></dd>
                </div>
              </dl>
            </aside>
            <section class="detail-related" id="related-reading" aria-label="Related articles">
              <div class="related-block">
                <h2>Keep reading</h2>
                <div class="related-list"><a class="related-card" href="/thinking/morgan-stanley-rubin-bom-teardown/">
                <span class="related-card-meta"><time datetime="2026-05-27">2026-05-27</time><span>12 min read</span></span>
                <strong>The $7.8M AI Rack Estimate: Reading Morgan Stanley&#039;s Rubin BOM Assumptions</strong>
                <em>A review of historical Rubin VR200 NVL72 rack estimates attributed to Morgan Stanley: GPU and memory shares, reproducible arithmetic, and the difference between BOM cost, rack price and margin. The $7.8M figure is not a current supplier quote; original pricing inputs remain unverified.</em>
                <span class="related-card-action">Read essay<span aria-hidden="true">→</span></span>
              </a><a class="related-card" href="/thinking/nic-unbundling/">
                <span class="related-card-meta"><time datetime="2026-11-07">2026-11-07</time><span>52 min read</span></span>
                <strong>When One NIC Splits into Three Devices: The New Division of Labor in AI Cluster Networking</strong>
                <em>AI did not simply make the NIC more important — it redistributed the network&#039;s functions and budget across three classes of devices: the SuperNIC running transport protocol state machines, the memory-semantic scale-up interface, and the photonics physical layer. Three functions, three businesses, each with its own competitive landscape. This piece explains the mechanisms and the commercial status as of November 2026, with three judgments and five verification points.</em>
                <span class="related-card-action">Read essay<span aria-hidden="true">→</span></span>
              </a><a class="related-card" href="/thinking/kv-cache-infrastructure-layer/">
                <span class="related-card-meta"><time datetime="2026-07-12">2026-07-12</time><span>86 min read</span></span>
                <strong>KV Cache as Infrastructure: When the Cache Layer Decouples from the Inference Engine</strong>
                <em>Reasoning system design from workload physics. Six cluster challenges, post-CXL hardware reasoning, AFD bandwidth economics, KV Memory Node architecture.</em>
                <span class="related-card-action">Read essay<span aria-hidden="true">→</span></span>
              </a><a class="related-card" href="/thinking/google-vertical-integration/">
                <span class="related-card-meta"><time datetime="2026-11-12">2026-11-12</time><span>47 min read</span></span>
                <strong>Chips, Networks, and Power Plants: Google&#039;s Vertical Integration Loop</strong>
                <em>The bottleneck of AI compute is shifting from chips to power. In the same week, Google launched two new TPU systems and bought a data center site in Wyoming. Behind the four TPU systems released this year sit only two silicon designs; the self-developed data center network has been evolving for two decades since the first-generation Firehose in 2005; the Crusoe deal brings power and land inside the operating radius. This article takes the vertical-integration route apart across four layers - chips, network, software, and power - and marks what it is made of and where its boundaries run.</em>
                <span class="related-card-action">Read essay<span aria-hidden="true">→</span></span>
              </a></div>
              </div>
              <nav class="detail-prevnext" aria-label="Browse by publication date"><a href="/thinking/domestic-chip-replacement-speed/"><span>Newer</span><strong>The Real Pace of China&#039;s Domestic Chip Substitution</strong></a><a href="/thinking/intelligent-org-anatomy/"><span>Older</span><strong>Anatomy of the Intelligent Organization: Form, Collaboration, Mechanisms, and Architecture</strong></a></nav>
            </section>
            <nav class="detail-footer-nav">
              <a class="detail-return js-detail-bottom-back" href="/thinking/">← Back to Thinking</a>
            </nav>
          </article>
          <div class="detail-aside-shell">
            <aside class="detail-aside card">
              <h2 class="aside-title js-detail-aside-title">Article Notes</h2>
              <div class="tag-list js-detail-tags"><span class="tag">AI</span><span class="tag">autonomous-driving</span><span class="tag">hardware</span></div>
              <div class="detail-toc js-detail-toc visible" data-server-rendered="true" aria-label="Article outline"><span class="detail-toc-label">Outline</span><a class="detail-toc-link depth-h2" href="#article-section-1" data-detail-toc-link="article-section-1"><span>1 Display and Driving Share Visual Features</span></a><a class="detail-toc-link depth-h2" href="#article-section-2" data-detail-toc-link="article-section-2"><span>2 How the Next Segment of Video Is Generated</span></a><a class="detail-toc-link depth-h2" href="#article-section-3" data-detail-toc-link="article-section-3"><span>3 36 Frames per Second Is Not 28-Millisecond Freshness</span></a><a class="detail-toc-link depth-h2" href="#article-section-4" data-detail-toc-link="article-section-4"><span>4 Where the Field Actually Stands</span></a><a class="detail-toc-link depth-h2" href="#article-section-5" data-detail-toc-link="article-section-5"><span>Side by Side Four In-Car Displays</span></a><a class="detail-toc-link depth-h2" href="#article-section-6" data-detail-toc-link="article-section-6"><span>5 The Hardest Boundaries to Hold In-Car</span></a><a class="detail-toc-link depth-h2" href="#article-section-7" data-detail-toc-link="article-section-7"><span>Fog-Night Footage Outside View and Generated Frame in One Shot</span></a><a class="detail-toc-link depth-h2" href="#article-section-8" data-detail-toc-link="article-section-8"><span>6 The Screen Is Tappable; the Spot Still Needs Planning-Side Confirmation</span></a><a class="detail-toc-link depth-h2" href="#article-section-9" data-detail-toc-link="article-section-9"><span>Parking Footage Tap and Execution Are Two Steps</span></a><a class="detail-toc-link depth-h2" href="#article-section-10" data-detail-toc-link="article-section-10"><span>Closing Making the Car Legible</span></a><a class="detail-toc-link depth-h2" href="#article-section-11" data-detail-toc-link="article-section-11"><span>Sources and Demonstrations</span></a></div>
              <div class="detail-note">
                <span class="detail-label js-detail-updated-label">Updated</span>
                <strong class="js-detail-updated">2026-11-28</strong>
              </div>
            </aside>
          </div>
        </div>
      </section>
      <footer class="footer" id="contact">
        
        <div class="footer-bottom"><span class="footer-legal" data-footer-legal>© 2026 Phoenix Lee · <a href="https://creativecommons.org/licenses/by-nc-nd/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-ND 4.0</a> · <a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">京ICP备2026027931号</a></span><span data-i18n="footer.tagline">Judgment first. Outcomes as the pull.</span><a href="/updates/" data-site-updates-footer data-i18n="updates.title">Site updates</a><a href="/privacy/" data-privacy-footer>Privacy</a><a href="#top" data-i18n="footer.back">Back to top ↑</a></div>
      </footer>
    </main>
  </div>

  <script src="/assets/site.js?v=20261201-publish-receipt"></script>
</body>
</html>