// 把几家媒体报道的同一件事归到一起。只看英文标题和开头用词，不问模型，不花额度。
const COMMON = new Set("a an the and or of to in on at for from by with as is are was were be been it its this that these those has have had will would may could can after before over under into out up down off about amid than then more most new first says said say report reports reported news today week year day crypto cryptocurrency blockchain digital asset company why how what when who not no but his her their they he she we you your while during also just now still set get gets make makes million billion us".split(" "));
type Piece = {title: string; excerpt: string; at: number; source: string};
const words = (text: string) => (text.toLowerCase().replace(/(?<=\d),(?=\d)/g, "").replace(/[’']s\b/g, "").match(/[a-z]+(?:[-.][a-z]+)*|\d+(?:\.\d+)?/g) ?? [])
  .flatMap(word => word.split("-")).filter(word => word.length > 1 && !COMMON.has(word)).map(word => word.replace(/(?<=\w{4})(?:ies|ing|ers|es|ed|er|s|e)$/, ""));

/** 返回一组组的下标，每组按时间从早到晚 */
export function group(items: Piece[], alike = 0.25, within = 36 * 3600_000): number[][] {
  const bags = items.map(item => {
    const bag = new Map<string, number>();
    for (const word of words(item.excerpt.slice(0, 300))) bag.set(word, 0.4);
    for (const word of words(item.title)) bag.set(word, 1);
    return bag;
  });
  const seen = new Map<string, number>();
  for (const bag of bags) for (const word of bag.keys()) seen.set(word, (seen.get(word) ?? 0) + 1);
  // 越少见的词越能说明是同一件事
  for (const bag of bags) {
    for (const [word, weight] of bag) bag.set(word, weight * Math.log((items.length + 1) / seen.get(word)!));
    const size = Math.hypot(...bag.values()) || 1;
    for (const [word, weight] of bag) bag.set(word, weight / size);
  }
  const score = (a: Map<string, number>, b: Map<string, number>) => { let sum = 0; for (const [word, weight] of a) sum += weight * (b.get(word) ?? 0); return sum; };
  const groups: number[][] = [];
  for (const i of items.map((_, i) => i).sort((a, b) => items[a]!.at - items[b]!.at)) {
    let best: number[] | undefined, top = alike;
    for (const members of groups) {
      if (items[i]!.at - items[members[0]!]!.at > within) continue;
      // 同一家的两条多半是同一个模板写的不同内容，除非几乎一样
      const mean = members.reduce((sum, j) => sum + score(bags[i]!, bags[j]!), 0) / members.length;
      if (mean >= top && (mean > 0.6 || members.every(j => items[j]!.source !== items[i]!.source))) top = mean, best = members;
    }
    if (best) best.push(i); else groups.push([i]);
  }
  return groups;
}
