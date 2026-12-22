/**
 * Busca estabelecimentos em tempo real na Places API (New).
 *
 * O navegador nunca recebe a chave do Google. A resposta contém somente os
 * campos usados pela tela; a tabela da prospecção guarda apenas `place_id` e
 * informações de acompanhamento escritas pela equipe.
 */

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const GOOGLE_PLACES_API_KEY = Deno.env.get('GOOGLE_PLACES_API_KEY') ?? ''

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return resposta({ ok: false, motivo: 'metodo_invalido' }, 405)

  try {
    const authorization = req.headers.get('authorization') ?? ''
    if (!authorization.startsWith('Bearer ')) return resposta({ ok: false, motivo: 'sem_sessao' }, 401)

    const sessao = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: authorization },
    })
    if (!sessao.ok) return resposta({ ok: false, motivo: 'sem_sessao' }, 401)
    const usuario = await sessao.json() as { id?: string }
    if (!usuario.id) return resposta({ ok: false, motivo: 'sem_sessao' }, 401)

    const perfilUrl = new URL(`${SUPABASE_URL}/rest/v1/usuarios`)
    perfilUrl.searchParams.set('select', 'ativo')
    perfilUrl.searchParams.set('id', `eq.${usuario.id}`)
    perfilUrl.searchParams.set('limit', '1')
    const perfil = await fetch(perfilUrl, {
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      },
    })
    if (!perfil.ok) return resposta({ ok: false, motivo: 'perfil_indisponivel' }, 503)
    const perfis = await perfil.json() as { ativo?: boolean }[]
    if (!perfis[0]?.ativo) return resposta({ ok: false, motivo: 'usuario_inativo' }, 403)

    if (!GOOGLE_PLACES_API_KEY) return resposta({ ok: false, motivo: 'integracao_nao_configurada' }, 503)

    const corpo = await req.json().catch(() => null) as { consulta?: unknown } | null
    const consulta = typeof corpo?.consulta === 'string' ? corpo.consulta.trim() : ''
    if (consulta.length < 3 || consulta.length > 120) {
      return resposta({ ok: false, motivo: 'consulta_invalida' }, 400)
    }

    const busca = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_PLACES_API_KEY,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.googleMapsUri',
      },
      body: JSON.stringify({
        textQuery: consulta,
        languageCode: 'pt-BR',
        regionCode: 'BR',
        maxResultCount: 20,
      }),
    })

    if (!busca.ok) {
      console.error('Places API recusou busca:', busca.status)
      return resposta({ ok: false, motivo: busca.status === 429 ? 'limite_google' : 'erro_google' }, 502)
    }

    const dados = await busca.json() as {
      places?: {
        id?: string
        displayName?: { text?: string }
        formattedAddress?: string
        googleMapsUri?: string
      }[]
    }

    const lugares = (dados.places ?? [])
      .filter((p) => p.id && p.displayName?.text)
      .map((p) => ({
        placeId: p.id!,
        nome: p.displayName!.text!,
        endereco: p.formattedAddress ?? '',
        mapsUrl: p.googleMapsUri ?? `https://www.google.com/maps/search/?api=1&query_place_id=${encodeURIComponent(p.id!)}`,
      }))

    return resposta({ ok: true, lugares })
  } catch (erro) {
    console.error('Falha na busca de prospecção:', erro)
    return resposta({ ok: false, motivo: 'erro_interno' }, 500)
  }
})
