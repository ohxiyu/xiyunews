// 深色模式跟随系统
const dark = matchMedia("(prefers-color-scheme: dark)"), html = document.documentElement;
const paint = () => html.classList.toggle("dark", html.dataset.theme ? html.dataset.theme === "dark" : dark.matches);
paint();
dark.addEventListener("change", paint);
new MutationObserver(paint).observe(html, { attributeFilter: ["data-theme"] });
