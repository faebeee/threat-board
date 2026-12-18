/** Joins the class names that are set, so optional classes need no template strings: `cx("panel", sub && "sub-head")`. */
export const cx = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(" ");
