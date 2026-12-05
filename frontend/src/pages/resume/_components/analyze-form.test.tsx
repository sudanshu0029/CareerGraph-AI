import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { getInterviewProfile } from "@/lib/api/index.ts";
import AnalyzeForm from "./analyze-form.tsx";

vi.mock("@/lib/api/index.ts", () => ({ getInterviewProfile: vi.fn() }));
beforeEach(() => {
  vi.mocked(getInterviewProfile).mockResolvedValue({
    profile_available: false, target_role: null, available_roles: ["AI Engineer", "Software Engineer"],
  });
});

it("offers backend roles and submits a supported role with the chosen file", async () => {
  const onSubmit = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}><AnalyzeForm initialRole="Backend Developer" submitting={false} onSubmit={onSubmit} /></QueryClientProvider>);
  await screen.findByRole("option", { name: "Software Engineer" });
  const submit = screen.getByRole("button", { name: "Analyze resume" });
  expect(submit).toBeDisabled();
  expect(screen.queryByRole("option", { name: "Backend Developer" })).toBeNull();
  const file = new File(["fixture"], "resume.pdf", { type: "application/pdf" });
  fireEvent.change(screen.getByLabelText("Resume file"), { target: { files: [file] } });
  await userEvent.selectOptions(screen.getByLabelText("Target role"), "Software Engineer");
  await userEvent.click(submit);
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith(file, "Software Engineer");
});
