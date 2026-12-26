import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Message } from "../../src/components/ui/message";
import { en } from "../../src/lib/en";

test("server renders a heading and escapes content", () => {
  const html = renderToStaticMarkup(
    createElement(Message, { title: en.empty, text: "<script>" }),
  );
  expect(html).toContain("<h2>No products yet</h2>");
  expect(html).toContain("&lt;script&gt;");
});
