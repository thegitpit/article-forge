export const EXPANDING_BLOCK_QUOTE_PRESENTATION_FIELDS = Object.freeze([
  Object.freeze({ name: "ExpandButtonCopy", type: "text", required: true }),
  Object.freeze({ name: "CollapseButtonCopy", type: "text", required: true }),
  Object.freeze({ name: "Boldify", type: "boolean" }),
  Object.freeze({ name: "Buttonify", type: "boolean" }),
  Object.freeze({ name: "InLineExpandCopy", type: "boolean" }),
  Object.freeze({ name: "RemoveDefaultText", type: "boolean" }),
  Object.freeze({ name: "ColorSelect", type: "storyblok-palette", role: "background" }),
  Object.freeze({ name: "BorderColorSelect", type: "storyblok-palette" }),
  Object.freeze({ name: "FontAndBorderColor", type: "storyblok-palette" }),
]);

export const EXPANDING_BLOCK_QUOTE_PALETTES = Object.freeze({
  ColorSelect: Object.freeze(["#D9F0D6", "#FFF5DC", "#EDE9F5", "#f6f7f8", "#FFFFFF"]),
  BorderColorSelect: Object.freeze(["#008561", "#FFCC50", "#652FD0", "#79818D", "#FFFFFF"]),
  FontAndBorderColor: Object.freeze(["#008561", "#4C9BEE", "#FFCC50", "#E5718D", "#946DDE"]),
});
