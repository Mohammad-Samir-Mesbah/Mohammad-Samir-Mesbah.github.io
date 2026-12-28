/* ============================================================
   مشغل صوت كسول: أي عنصر فيه data-sc بيفضل لينك عادي لساوندكلاود،
   وأول ما حد يدوس عليه بنحط مشغل ساوندكلاود المدمج مكانه.
   يعني مفيش iframe ولا أي سكربت من ساوندكلاود بيتحمّل قبل الضغط،
   ومفيش أي سكربتات تتبع من عندنا.
   ============================================================ */
(function () {
  var PLAYER = "https://w.soundcloud.com/player/?url=";
  var PARAMS =
    "&color=%23a9502f&auto_play=true&hide_related=true&show_comments=false" +
    "&show_user=true&show_reposts=false&show_teaser=false&visual=false";

  document.addEventListener("click", function (ev) {
    var target = ev.target;
    if (!target || !target.closest) return;
    var link = target.closest("[data-sc]");
    if (!link) return;
    var track = link.getAttribute("data-sc");
    if (!track) return;
    ev.preventDefault();

    var wrap = document.createElement("div");
    wrap.className = "poem-player audio-player";
    var frame = document.createElement("iframe");
    frame.src = PLAYER + encodeURIComponent(track) + PARAMS;
    frame.title = "مشغل التسجيل الصوتي";
    frame.loading = "lazy";
    frame.allow = "autoplay";
    frame.setAttribute("scrolling", "no");
    frame.setAttribute("frameborder", "no");
    wrap.appendChild(frame);
    link.parentNode.replaceChild(wrap, link);
  });
})();
