// 历史新闻的搜索。中文按相邻两个字切开，英文和数字按整词，存进 SQLite 自带的全文索引，查一次只读命中的几百行。
const PIECE = /\p{Script=Han}+|[a-z0-9]+/gu;
const HAN = /\p{Script=Han}/u;
/** “监管法案” → 监管 管法 法案 案。最后一个字单独留一份，搜单个字也能找到 */
const pairs = (run: string): string[] => [...run].map((char, i, all) => char + (all[i + 1] ?? ""));

export const words = (text: string): string => (text.toLowerCase().match(PIECE) ?? []).flatMap(piece => HAN.test(piece) ? pairs(piece) : piece).join(" ");

/** 读者输入的词，统一写法，最长 40 个字 */
export const tidy = (asked: string | null): string => (asked ?? "").replace(/\s+/g, " ").trim().slice(0, 40).toLowerCase();

/** 换成索引的查询：空格隔开的词都要有；中文要连着出现，英文认开头。只剩字母、数字和汉字，不会变成别的指令。 */
export const question = (asked: string): string => (asked.toLowerCase().match(PIECE) ?? []).map(piece => {
  if (!HAN.test(piece)) return `"${piece}"${piece.length > 2 ? "*" : ""}`;
  return piece.length === 1 || [...piece].length === 1 ? `"${piece}"*` : `"${pairs(piece).slice(0, -1).join(" ")}"`;
}).join(" AND ");
