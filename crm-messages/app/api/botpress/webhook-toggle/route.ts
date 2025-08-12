import { NextResponse } from "next/server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try {
    const { enabled } = (await req.json()) as { enabled: boolean }

    const token = process.env.BOTPRESS_ACCESS_TOKEN
    const botId = process.env.BOTPRESS_BOT_ID
    const workspaceId = process.env.BOTPRESS_WORKSPACE_ID
    const table = process.env.BOTPRESS_TABLE_NAME || "ActiveTable"
    const rowId = Number(process.env.BOTPRESS_ACTIVE_ROW_ID || 1)
    const fieldName = process.env.BOTPRESS_ACTIVE_FIELD || "Activo"

    if (!token || !botId || !workspaceId) {
      return NextResponse.json({ error: "Faltan BOTPRESS_ACCESS_TOKEN, BOTPRESS_BOT_ID o BOTPRESS_WORKSPACE_ID" }, { status: 500 })
    }

    const { Client } = await import("@botpress/client")
    const client = new Client({ token, botId, workspaceId })

    const result = await client.updateTableRows({
      table,
      rows: [
        {
          id: rowId,
          [fieldName]: enabled,
        } as any,
      ],
    })

    const { errors, warnings } = result
    if (errors && errors.length > 0) {
      return NextResponse.json({ error: "Botpress update error", details: errors }, { status: 500 })
    }

    return NextResponse.json({ success: true, warnings: warnings || [] })
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Error" }, { status: 500 })
  }
}


