export function parseListings(text) {
  // Stop at the personal correspondence that follows a pasted job brief.
  const [brief] = text
    .trim()
    .split(
      /^\s*(?:My Assessment of Both Opportunities|Regarding Your Questions)\s*$/im,
    );
  return brief
    .split(/(?=^ROLE\s+\d+\s*:)/im)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [heading, ...lines] = part.split(/\r?\n/);
      const body = lines.join("\n").trim();
      const field = (label) =>
        body
          .match(new RegExp("^" + label + ":[ \\t]*(.*)$", "im"))?.[1]
          ?.trim() || "";
      return {
        title: heading.replace(/^ROLE\s+\d+\s*:\s*/i, "").trim(),
        company: field("Company"),
        location: field("Location"),
        body,
      };
    });
}
