// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { Connector } from "@/stores/connectorsStore";
import { ConnectorCard } from "./ConnectorCard";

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

afterEach(cleanup);

const base: Connector = {
  id: "notion", name: "Notion", description: "Páginas y bases de datos", category: "productividad",
  kind: "mcp-oauth", status: "disconnected", toolsCount: 0, tools: [], confirmMode: "writes",
};

function setup(over: Partial<Connector> = {}, props: Partial<Parameters<typeof ConnectorCard>[0]> = {}) {
  const handlers = {
    onConnect: vi.fn(), onCancel: vi.fn(), onDisconnect: vi.fn(), onConfirmMode: vi.fn(),
  };
  render(
    <MemoryRouter>
      <ConnectorCard connector={{ ...base, ...over }} busy={false} locked={false} {...handlers} {...props} />
    </MemoryRouter>,
  );
  return handlers;
}

it("sin conectar ofrece «Conectar» y avisa con el id", () => {
  const h = setup();
  expect(screen.getByText("Sin conectar")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Conectar" }));
  expect(h.onConnect).toHaveBeenCalledWith("notion");
});

it("con otro flujo en curso, «Conectar» queda deshabilitado", () => {
  setup({}, { locked: true });
  expect((screen.getByRole("button", { name: "Conectar" }) as HTMLButtonElement).disabled).toBe(true);
});

it("si requiere autorización, el botón es «Reconectar»", () => {
  const h = setup({ status: "needs_auth" });
  expect(screen.getByText("Requiere autorización")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Reconectar" }));
  expect(h.onConnect).toHaveBeenCalledWith("notion");
});

it("mientras espera la autorización muestra el estado y permite cancelar", () => {
  const h = setup({}, { busy: true });
  expect(screen.getByRole("status").textContent).toContain("Esperando la autorización");
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(h.onCancel).toHaveBeenCalled();
});

it("conectado: lista las herramientas, marca cuáles modifican y deja cambiar la confirmación", () => {
  const h = setup({
    status: "connected", toolsCount: 2,
    tools: [
      { name: "search", description: "Busca", readOnly: true },
      { name: "create_page", description: "Crea", readOnly: false },
    ],
  });
  expect(screen.getByText("Conectado")).toBeTruthy();
  expect(screen.queryByText("create_page")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /2 herramientas/ }));
  expect(screen.getByText("search")).toBeTruthy();
  expect(screen.getByText("solo lectura")).toBeTruthy();
  expect(screen.getByText("modifica")).toBeTruthy();

  fireEvent.change(screen.getByLabelText("Confirmación de acciones"), { target: { value: "always" } });
  expect(h.onConfirmMode).toHaveBeenCalledWith("notion", "always");

  fireEvent.click(screen.getByRole("button", { name: "Desconectar" }));
  expect(h.onDisconnect).toHaveBeenCalledWith("notion");
});

it("un error del servidor se muestra en la tarjeta", () => {
  setup({ status: "error", error: "no respondió" });
  expect(screen.getByText("no respondió")).toBeTruthy();
});

it("los conectores nativos de Google se administran desde el Perfil", () => {
  setup({ id: "google-gmail", name: "Gmail", kind: "nativo", googleService: "gmail", available: true });
  const link = screen.getByRole("link", { name: /Conectar en Perfil/ });
  expect(link.getAttribute("href")).toBe("/settings/perfil");
  expect(screen.queryByRole("button", { name: "Conectar" })).toBeNull();
});

it("si Google no está configurado en el servidor, lo dice en vez de ofrecer un enlace roto", () => {
  setup({ id: "google-gmail", name: "Gmail", kind: "nativo", available: false });
  expect(screen.getByText("Google no está configurado en este servidor.")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});

it("cada conector del catálogo muestra el logo real de su app, no una letra", () => {
  setup({ id: "notion" });
  expect(screen.getByTestId("icon-notion").getAttribute("src")).toMatch(/notion.*\.svg|^data:image\/svg/);
});

it("un conector sin logo cae a su inicial", () => {
  setup({ id: "desconocido", name: "Zeta" });
  expect(screen.queryByTestId("icon-desconocido")).toBeNull();
  expect(screen.getByText("Z")).toBeTruthy();
});

it("cada logo registrado apunta a un archivo, sin entradas vacías", async () => {
  const { CONNECTOR_ICONS } = await import("./connector-icons");
  const ids = Object.keys(CONNECTOR_ICONS);
  expect(ids.length).toBeGreaterThanOrEqual(32);
  for (const id of ids) expect(CONNECTOR_ICONS[id], id).toBeTruthy();
});
