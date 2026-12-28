// 原始新闻面板：筛选、展开、复制、标出上次之后新到的、隔一阵回来时自动刷新
const rows = [...document.querySelectorAll(".desk li")], [find, from] = document.querySelectorAll(".find>*"), none = document.querySelector(".none");
const sift = () => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  for (const li of rows) li.hidden = !!(from.value && li.dataset.s !== from.value) || !words.every((w) => (li.textContent + li.dataset.en).toLowerCase().includes(w));
  none.hidden = rows.some((li) => !li.hidden);
};
find.form.addEventListener("submit", (e) => e.preventDefault());
find.addEventListener("input", sift);
from.addEventListener("change", sift);
sift();
document.querySelector(".desk ol").addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.className === "more") {
    const open = button.getAttribute("aria-expanded") === "false";
    button.setAttribute("aria-expanded", open);
    button.textContent = open ? "收起" : "展开全文";
    if (!open) button.closest("li").scrollIntoView({block: "nearest"});
    return;
  }
  const li = button.closest("li"), text = [li.querySelector("a"), li.querySelector("p")].filter(Boolean).map((x) => x.textContent).join("\n\n");
  let done = true;
  try { await navigator.clipboard.writeText(text); } catch { done = false; }
  button.textContent = done ? "已复制" : "失败";
  button.classList.toggle("ok", done);
  setTimeout(() => { button.textContent = "复制"; button.classList.remove("ok"); }, 1500);
});
try {
  const seen = Number(localStorage.getItem("desk-seen"));
  for (const li of rows) li.classList.toggle("new", seen > 0 && li.dataset.n > seen);
  localStorage.setItem("desk-seen", Math.max(seen, ...rows.map((li) => Number(li.dataset.n))));
} catch { /* 不能存就不标 */ }
const opened = Date.now();
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - opened > 600000 && !find.value && !from.value) location.reload(); });
