// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiClient } from "@/lib/api";
import {
  ConnectorFlowCancelled, ConnectorFlowError, connectConnectorFlow,
} from "./connectors-external";

vi.mock("@/lib/api", () => ({ apiClient: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(apiClient).mockReset();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.unstubAllGlobals();
});

it("escritorio: pide el flujo externo y consulta el ticket hasta que termina", async () => {
  vi.mocked(apiClient)
    .mockResolvedValueOnce({ ticket: "t1" })
    .mockResolvedValueOnce({ status: "pending" })
    .mockResolvedValueOnce({ status: "done", purpose: "connect" });

  const done = connectConnectorFlow("notion", new AbortController().signal);
  await vi.advanceTimersByTimeAsync(1500);
  await vi.advanceTimersByTimeAsync(1500);
  await done;

  expect(apiClient).toHaveBeenNthCalledWith(1, "/api/connectors/notion/connect",
    expect.objectContaining({ method: "POST", body: { external: true } }));
  expect(apiClient).toHaveBeenNthCalledWith(2, "/api/connectors/ticket?id=t1", expect.objectContaining({ requireAuth: false }));
});

it("escritorio: un error del ticket llega con su código", async () => {
  vi.mocked(apiClient)
    .mockResolvedValueOnce({ ticket: "t1" })
    .mockResolvedValueOnce({ status: "error", error: "denied" });
  const done = connectConnectorFlow("notion", new AbortController().signal);
  const assertion = expect(done).rejects.toMatchObject({ code: "denied" });
  await vi.advanceTimersByTimeAsync(1500);
  await assertion;
  await expect(done).rejects.toBeInstanceOf(ConnectorFlowError);
});

it("escritorio: cancelar corta la espera sin error", async () => {
  vi.mocked(apiClient).mockResolvedValueOnce({ ticket: "t1" });
  const ctrl = new AbortController();
  const done = connectConnectorFlow("notion", ctrl.signal);
  const assertion = expect(done).rejects.toBeInstanceOf(ConnectorFlowCancelled);
  ctrl.abort();
  await vi.advanceTimersByTimeAsync(1500);
  await assertion;
});

it("si el gateway ya lo tenía conectado (tokens válidos), termina sin esperar nada", async () => {
  vi.mocked(apiClient).mockResolvedValueOnce({ connected: true });
  await connectConnectorFlow("notion", new AbortController().signal);
  expect(apiClient).toHaveBeenCalledTimes(1);
});

it("navegador: no pide flujo externo", async () => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  vi.mocked(apiClient).mockResolvedValueOnce({ connected: true });
  await connectConnectorFlow("notion", new AbortController().signal);
  expect(apiClient).toHaveBeenCalledWith("/api/connectors/notion/connect",
    expect.objectContaining({ body: { external: false } }));
});
