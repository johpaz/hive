// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api";
import { swal } from "@/lib/swal";
import { connectConnectorFlow } from "@/lib/connectors-external";
import { useConnectorsStore, type Connector } from "@/stores/connectorsStore";
import { ConnectorsPage } from "./ConnectorsPage";

vi.mock("@/lib/api", () => ({ apiClient: vi.fn() }));
vi.mock("@/components/ui/select", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <>{children}</>;
  return {
    Select: ({ children, value, onValueChange }: { children: ReactNode; value: string; onValueChange: (v: string) => void }) => (
      <select value={value} onChange={(e) => onValueChange(e.target.value)}>{children}</select>
    ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: Pass,
    SelectItem: ({ value, children }: { value: string; children: ReactNode }) => <option value={value}>{children}</option>,
  };
});
vi.mock("@/lib/swal", () => ({ swal: { fire: vi.fn() } }));
vi.mock("@/lib/connectors-external", async (orig) => ({
  ...(await orig<typeof import("@/lib/connectors-external")>()),
  connectConnectorFlow: vi.fn(),
}));

const notion: Connector = {
  id: "notion", name: "Notion", description: "Páginas", category: "productividad", kind: "mcp-oauth",
  status: "disconnected", toolsCount: 0, tools: [], confirmMode: "writes",
};
const gmail: Connector = {
  id: "google-gmail", name: "Gmail", description: "Correos", category: "google", kind: "nativo",
  status: "disconnected", toolsCount: 0, tools: [], confirmMode: "writes", googleService: "gmail", available: true,
};

let list: Connector[];

beforeEach(() => {
  list = [notion, gmail];
  useConnectorsStore.setState({ connectors: [], isLoading: false, error: null, busyId: null, controller: null });
  vi.mocked(apiClient).mockImplementation((async (url: string) =>
    url === "/api/connectors" ? { connectors: list } : { ok: true }) as never);
  vi.mocked(swal.fire).mockResolvedValue({ isConfirmed: true } as never);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState({}, "", "/");
});

const renderPage = () => render(<MemoryRouter><ConnectorsPage /></MemoryRouter>);

it("lista el catálogo agrupado por categoría", async () => {
  renderPage();
  const productividad = await screen.findByRole("region", { name: "Productividad" });
  expect(within(productividad).getByText("Notion")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "Google" })).getByText("Gmail")).toBeTruthy();
});

it("conectar inicia el flujo y refresca el estado al terminar", async () => {
  vi.mocked(connectConnectorFlow).mockImplementation(async () => {
    list = [{ ...notion, status: "connected", toolsCount: 3 }, gmail];
  });
  renderPage();
  const card = await screen.findByTestId("connector-notion");
  fireEvent.click(within(card).getByRole("button", { name: "Conectar" }));

  await waitFor(() => expect(within(screen.getByTestId("connector-notion")).getByText("Conectado")).toBeTruthy());
  expect(connectConnectorFlow).toHaveBeenCalledWith("notion", expect.any(AbortSignal));
});

it("si el flujo falla, avisa con un mensaje legible y no deja el botón bloqueado", async () => {
  const { ConnectorFlowError } = await import("@/lib/connectors-external");
  vi.mocked(connectConnectorFlow).mockRejectedValue(new ConnectorFlowError("denied"));
  renderPage();
  fireEvent.click(within(await screen.findByTestId("connector-notion")).getByRole("button", { name: "Conectar" }));

  await waitFor(() => expect(swal.fire).toHaveBeenCalledWith(expect.objectContaining({ text: "Cancelaste la autorización." })));
  await waitFor(() => expect((within(screen.getByTestId("connector-notion")).getByRole("button", { name: "Conectar" }) as HTMLButtonElement).disabled).toBe(false));
});

it("desconectar pide confirmación antes de llamar al gateway", async () => {
  list = [{ ...notion, status: "connected" }, gmail];
  renderPage();
  fireEvent.click(within(await screen.findByTestId("connector-notion")).getByRole("button", { name: "Desconectar" }));

  await waitFor(() => expect(apiClient).toHaveBeenCalledWith("/api/connectors/notion/disconnect", { method: "POST" }));
  expect(swal.fire).toHaveBeenCalledWith(expect.objectContaining({ title: "¿Desconectar Notion?" }));
});

it("si el usuario no confirma, no se desconecta", async () => {
  vi.mocked(swal.fire).mockResolvedValue({ isConfirmed: false } as never);
  list = [{ ...notion, status: "connected" }, gmail];
  renderPage();
  fireEvent.click(within(await screen.findByTestId("connector-notion")).getByRole("button", { name: "Desconectar" }));
  await waitFor(() => expect(swal.fire).toHaveBeenCalled());
  expect(apiClient).not.toHaveBeenCalledWith("/api/connectors/notion/disconnect", expect.anything());
});

it("cambiar la confirmación llama al gateway y se refleja al instante", async () => {
  list = [{ ...notion, status: "connected", toolsCount: 1, tools: [{ name: "search", description: "", readOnly: true }] }, gmail];
  renderPage();
  const select = await screen.findByLabelText("Confirmación de acciones");
  fireEvent.change(select, { target: { value: "never" } });

  expect((screen.getByLabelText("Confirmación de acciones") as HTMLSelectElement).value).toBe("never");
  await waitFor(() => expect(apiClient).toHaveBeenCalledWith("/api/connectors/notion/confirm",
    expect.objectContaining({ method: "PUT", body: { mode: "never" } })));
});

it("al volver del callback en el navegador muestra el resultado y limpia la URL", async () => {
  window.history.replaceState({}, "", "/conectores?connector_error=exchange_failed");
  renderPage();
  await waitFor(() => expect(swal.fire).toHaveBeenCalledWith(
    expect.objectContaining({ icon: "error", text: "El servicio rechazó la autorización. Inténtalo de nuevo." })));
  expect(window.location.search).toBe("");
});

it("ordena las categorías por su orden de pantalla, no por el del catálogo", async () => {
  list = [
    { ...gmail },
    { ...notion, id: "stripe", name: "Stripe", category: "finanzas" },
    { ...notion },
    { ...notion, id: "figma", name: "Figma", category: "diseno" },
  ];
  renderPage();
  await screen.findByRole("region", { name: "Productividad" });
  expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label")))
    .toEqual(["Productividad", "Diseño y contenido", "Pagos y finanzas", "Google"]);
});
