// 殘像 · 시안 B 「오행 그래픽」: 원국 아래에 오행 분포 막대를 붙인다.
// 계산은 하지 않고, 이미 그려진 원국 칸의 오행 표시(el-*)만 센다.
(function () {
  var EL = ['el-wood', 'el-fire', 'el-earth', 'el-metal', 'el-water'];
  var NAME = ['木', '火', '土', '金', '水'];
  var KOR = ['목', '화', '토', '금', '수'];

  function build() {
    var grid = document.querySelector('#view-result .pillars-4');
    if (!grid) return;
    var next = grid.nextElementSibling;
    if (next && next.classList.contains('sk-ohaeng')) return;
    var count = [0, 0, 0, 0, 0];
    grid.querySelectorAll('.pillar-block').forEach(function (block) {
      EL.forEach(function (cls, i) { if (block.classList.contains(cls)) count[i] += 1; });
    });
    var total = count.reduce(function (a, b) { return a + b; }, 0);
    if (!total) return;
    var box = document.createElement('div');
    box.className = 'sk-ohaeng';
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', '오행 분포: ' + KOR.map(function (k, i) { return k + ' ' + count[i]; }).join(', '));
    box.innerHTML =
      '<div class="sk-ohaeng-bar" aria-hidden="true">' +
      count.map(function (v, i) { return v ? '<span class="' + EL[i] + '" style="flex:' + v + '"></span>' : ''; }).join('') +
      '</div><div class="sk-ohaeng-legend" aria-hidden="true">' +
      count.map(function (v, i) { return '<span class="' + EL[i] + (v ? '' : ' zero') + '"><b>' + NAME[i] + '</b>' + v + '</span>'; }).join('') +
      '</div>';
    grid.after(box);
  }

  function start() {
    var view = document.getElementById('view-result');
    if (!view) return;
    build();
    new MutationObserver(build).observe(view, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
