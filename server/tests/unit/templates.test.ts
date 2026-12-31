import { describe, expect, it } from "vitest";
import { resetPasswordEmail, verifyEmail } from "../../src/emails/templates.js";

const LINK = "http://localhost:5173/somewhere?token=abc_DEF-123";
const EVIL_NAME = "<script>alert(1)</script>";

describe.each([
  ["verifyEmail", verifyEmail],
  ["resetPasswordEmail", resetPasswordEmail],
])("%s", (_name, template) => {
  it("escapes HTML in the user's name", () => {
    const email = template({ name: EVIL_NAME, link: LINK });

    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("puts the link in both the HTML and the plain text", () => {
    const email = template({ name: "Ravi", link: LINK });

    expect(email.html).toContain(LINK);
    expect(email.text).toContain(LINK);
  });
});
