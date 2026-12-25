/* 九类专项积累数据骨架：网页端与小程序端共用同一份源数据，压缩后由 special 块下发 */
(function () {
  const data = {
    categories: [
      { id: "word", name: "单词", icon: "🔤", color: "#35c59b", tip: "初高中英语词汇完整体系：初中按主题词群、词法、短语与易混辨析铺开，高中按课标核心词、搭配、熟词生义与构词法进阶；隐藏释义自测拼写。",
        groups: [{ id: "junior", name: "初中" }, { id: "senior", name: "高中" }] },
      { id: "grammar", name: "语法", icon: "📐", color: "#35c59b", tip: "初高中必学语法体系：先记规则名称，再背典型例句，做题时先判时态与结构。" },
      { id: "writing", name: "作文", icon: "✍️", color: "#f58a3c", tip: "按昆明中考、云南高考常见命题方向整理的参考范文：先审题立意，再套结构，最后积累可迁移的句式与素材。",
        groups: [{ id: "chinese", name: "语文" }, { id: "english", name: "英语" }] },
      { id: "classical", name: "文言文", icon: "📜", color: "#f58a3c", tip: "初高中课本必背文言文：原文名段 + 逐句释义 + 虚词活用句式；翻译坚持留、换、补、调。" },
      { id: "reading", name: "阅读", icon: "🔍", color: "#f58a3c", tip: "初高中重点课外读物：每部给一段可直接仿写的赏析示范，答题按「手法 + 内容 + 效果」分点写。" },
      { id: "poetry", name: "诗词", icon: "🌙", color: "#f58a3c", tip: "初高中课本必背诗词曲：原文 + 释义 + 意象手法情感；默写注意易错字。" },
      { id: "famous", name: "名句", icon: "⭐", color: "#ffb028", tip: "初高中默写与作文可用名句，兼收现代文、外国名言与教材金句；写完回看上下句是否连贯。" },
      { id: "idiom", name: "成语", icon: "🧩", color: "#ffb028", tip: "初高中常考成语与歇后语：重点看误用类型——望文生义、褒贬、对象、语义重复、谦敬。" },
      { id: "formula", name: "公式", icon: "∑", color: "#1aa9c4", tip: "初高中数学、物理、化学核心公式：记公式同时记符号含义和适用条件，配合隐藏功能默写自测。" }
    ],
    items: []
  };

  window.SPECIAL_DATA = data;
  window.addSpecial = function (cat, rows, group) {
    rows.forEach(function (r, i) {
      data.items.push({
        id: cat + "-" + (data.items.filter(x => x.cat === cat).length + 1),
        cat: cat,
        group: group || "",
        term: r[0],
        detail: r[1],
        example: r[2] || "",
        tag: r[3] || ""
      });
    });
  };
})();
