/** 題名と URL を、Markdown のリンクにする。リンクがそこで切れてしまう記号は、書き換える。 */
export function markdownLink(title, url) {
  const text = title.replace(/\s+/g, " ").trim().replace(/[\\[\]]/g, "\\$&");
  return `[${text || url}](${url.replaceAll("(", "%28").replaceAll(")", "%29")})`;
}
