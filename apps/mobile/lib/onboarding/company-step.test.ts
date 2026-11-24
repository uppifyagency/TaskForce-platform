import type { CompanyOnboarding } from "@rakazo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { firstRunPath, openCompanyStep, setCompanyStepShown } from "./company-step";

afterEach(() => setCompanyStepShown(false));

const answers = (view: CompanyOnboarding) => () => Promise.resolve(view);
const fails = (error: unknown) => () => Promise.reject(error);

describe("firstRunPath", () => {
  it("opens the company step while it is open on the server", async () => {
    expect(await firstRunPath(answers({ status: "empty" }), false)).toBe("company");
  });

  it("keeps today's first bot when the step is not offered", async () => {
    expect(await firstRunPath(answers({ status: "not_offered" }), false)).toBe("firstBot");
  });

  it("keeps today's first bot on a server that refuses the read", async () => {
    const missing = Object.assign(new Error("Not found"), { status: 404 });
    expect(await firstRunPath(fails(missing), false)).toBe("firstBot");
  });

  it("asks again later when the read fails on the network", async () => {
    expect(await firstRunPath(fails(new TypeError("Network request failed")), false)).toBe("later");
  });

  it("keeps today's first bot for an account that still needs a model", async () => {
    const read = vi.fn(answers({ status: "empty" }));
    expect(await firstRunPath(read, true)).toBe("firstBot");
    expect(read).not.toHaveBeenCalled();
  });

  it("reloads the inbox once the team is made", async () => {
    const confirmed = { status: "confirmed", chiefBotId: "bot-1", groupId: "group-1" } as const;
    expect(await firstRunPath(answers(confirmed), false)).toBe("done");
  });
});

describe("openCompanyStep", () => {
  it("opens one copy until the screen closes", () => {
    const router = { push: vi.fn() };
    openCompanyStep(router);
    openCompanyStep(router);
    expect(router.push).toHaveBeenCalledTimes(1);
    setCompanyStepShown(false);
    openCompanyStep(router);
    expect(router.push).toHaveBeenCalledTimes(2);
  });
});
