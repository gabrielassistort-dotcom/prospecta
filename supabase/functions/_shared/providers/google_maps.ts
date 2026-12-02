// Google Maps · Places API (New): completa telefone, site e endereço da empresa (lead-enrich-ai).
// Chave de servidor do Google Cloud, com a Places API (New) habilitada. Docs: developers.google.com/maps/documentation/places/web-service/text-search
import { fetchJson, describeHttpError, type TestResult } from "./core.ts";

export const PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

interface PlacesError { error?: { status?: unknown; message?: unknown } }

export function placesHeaders(key: string, fieldMask: string): Record<string, string> {
  return { "X-Goog-Api-Key": key, "Content-Type": "application/json", "X-Goog-FieldMask": fieldMask };
}

// Uma consulta de 1 resultado (~US$ 0,032, dentro do crédito mensal do Google). Prova chave e API habilitada.
export async function testGoogleMaps(key: string): Promise<TestResult> {
  const { status, body } = await fetchJson("google_maps", PLACES_SEARCH_URL, {
    method: "POST",
    headers: placesHeaders(key, "places.displayName"),
    body: JSON.stringify({ textQuery: "Praça da Sé, São Paulo", languageCode: "pt-BR", regionCode: "BR", maxResultCount: 1 }),
  });
  const err = (body as PlacesError | null)?.error;
  const reason = String(err?.status || "");
  const detail = String(err?.message || "");
  if (status === 403 || reason === "PERMISSION_DENIED") {
    return { ok: false, message: /not (been )?(enabled|activated)|disabled/i.test(detail)
      ? "A Places API (New) não está habilitada neste projeto do Google Cloud. Habilite e teste de novo."
      : "Chave recusada pelo Google. Confira se a chave é de servidor e se a Places API (New) está liberada para ela." };
  }
  if (status === 400 && /API key not valid/i.test(detail)) return { ok: false, message: "Chave inválida no Google Cloud. Confira se copiou inteira." };
  if (status !== 200) return { ok: false, message: describeHttpError("Google Maps", status, body) };
  return { ok: true, message: "Conectado. A Places API (New) responde com esta chave." };
}
