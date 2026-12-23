import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Rich } from "@/app/(app)/coach/_rich";

const ok = (c: boolean, what: string) => console.log(c ? `  PASS ${what}` : `  FAIL ${what}`);
const html = (t: string) => renderToStaticMarkup(<Rich text={t} />);

// The exact shape the coach produced on the page.
const REAL = `To improve your job search outcomes, take the following actions:

1. **Revise CV (Score: n/a)**: Get a professional review.
2. **Explore New Roles**: Consider the Frontend Engineer position.

Focus on those with higher fit scores.`;

const out = html(REAL);
console.log("-- a real coach reply --");
ok(!out.includes("**"), "no literal asterisks survive");
ok(out.includes("<ol>") && (out.match(/<li>/g) ?? []).length === 2, "the numbered list becomes an <ol> with 2 items");
ok(out.includes("<b>Revise CV (Score: n/a)</b>"), "bold renders as <b>");
ok((out.match(/<p>/g) ?? []).length === 2, "the two prose lines become paragraphs");

console.log("\n-- other shapes --");
ok(html("- one\n- two").includes("<ul>"), "dashes make a <ul>");
ok(html("• one\n• two").includes("<ul>"), "bullets make a <ul>");
ok(html("1. a\n- b").includes("<ol>") && html("1. a\n- b").includes("<ul>"), "a switch of list type starts a new list");
ok(html("use `npm run dev` here").includes("<code>npm run dev</code>"), "inline code renders");
ok(html("plain text") === "<p>plain text</p>", "plain text is one paragraph");
ok(html("") === "", "empty input renders nothing");

console.log("\n-- nothing is ever treated as HTML --");
const nasty = html('<img src=x onerror="alert(1)"> and <script>alert(2)</script>');
ok(!nasty.includes("<img") && !nasty.includes("<script"), "tags in the model output are escaped, not run");
ok(nasty.includes("&lt;img") || nasty.includes("&lt;script"), `escaped: ${nasty.slice(0, 70)}…`);

console.log("\n-- malformed markdown does not break it --");
ok(html("**unclosed bold").includes("**unclosed"), "an unclosed ** is left as text");
ok(html("1. only one item").includes("<li>"), "a single-item list still renders");
