import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mutateAsync = vi.fn().mockResolvedValue({ id: "s1" });
const createTemplate = vi.fn();

vi.mock("@/hooks/useLeadSearches", () => ({ useLeadSearches: () => ({ createSearch: { mutateAsync } }) }));
vi.mock("@/hooks/useContacts", () => ({ useContacts: () => ({ lists: [] }) }));
vi.mock("@/hooks/useProviders", () => ({ useProviders: () => ({ byId: () => ({ enabled: true, status: "connected" }) }) }));
vi.mock("@/hooks/useFollowup", () => ({ useCreateFromTemplate: () => ({ mutate: createTemplate, isPending: false }) }));
vi.mock("@/lib/sessionToken", () => ({ sessionToken: async () => "tok" }));

import LeadSearchChat from "./LeadSearchChat";

// Resposta SSE da lead-search-ai-chat com a tool call que configura a busca.
function sseWithToolCall(args: Record<string, unknown>): Response {
  const chunk = { choices: [{ delta: { tool_calls: [{ function: { name: "configure_search", arguments: JSON.stringify(args) } }] } }] };
  const body = `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
  return new Response(new TextEncoder().encode(body), { status: 200 });
}

describe("LeadSearchChat: playbook no chat", () => {
  beforeEach(() => {
    mutateAsync.mockClear();
    createTemplate.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(sseWithToolCall({
      name: "Imóveis · Campeche", source: "facebook_groups", config: { audience: "b2c", query: "apartamento Campeche" },
    })));
    Element.prototype.scrollTo = () => {};
  });

  it("aplica a repetição sugerida na busca criada e mostra o atalho da cadência", async () => {
    render(<MemoryRouter><LeadSearchChat onBack={() => {}} /></MemoryRouter>);

    fireEvent.click(screen.getByRole("button", { name: "Imobiliária / corretor" }));

    expect(await screen.findByRole("button", { name: /Criar a cadência sugerida/ })).toBeInTheDocument();
    expect(screen.getByText(/Cadência sugerida:/)).toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: /Executar busca/ }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ source: "facebook_groups", audience: "b2c", autoExecute: true, scheduleMinutes: 30 });
    expect(await screen.findByText(/vai repetir a cada 30 min/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Criar a cadência sugerida/ }));
    // O modelo B2C usa {{prova_social}}: o mesmo atalho da Nova busca pergunta antes de criar.
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("sem playbook a busca roda uma vez e não oferece cadência", async () => {
    render(<MemoryRouter><LeadSearchChat onBack={() => {}} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Restaurantes em SP/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Executar busca/ }));
    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1));
    expect(mutateAsync.mock.calls[0][0]).toMatchObject({ scheduleMinutes: null });
    expect(screen.queryByRole("button", { name: /Criar a cadência sugerida/ })).toBeNull();
  });
});
