import { MessageSquare, LogOut, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useState } from "react"

export function Sidebar() {
  const [botEnabled, setBotEnabled] = useState(false)

  const toggleBot = async (checked: boolean) => {
    setBotEnabled(checked)
    try {
      await fetch("/api/botpress/webhook-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: checked }),
      })
    } catch (e) {
      // revert on error
      setBotEnabled(!checked)
    }
  }

  return (
    <div className="w-64 bg-white border-r border-gray-200 flex flex-col">
      {/* Logo */}
      <div className="p-4 border-b border-gray-200">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-purple-600 rounded-full flex items-center justify-center">
            <span className="text-white font-bold text-sm">C</span>
          </div>
          <span className="font-semibold text-gray-900">CRM Messages</span>
        </div>
      </div>

      {/* Menu Items */}
      <div className="flex-1 p-2">
        <Button
          variant="secondary"
          className="w-full justify-start mb-1 bg-purple-100 text-purple-700 hover:bg-purple-100"
        >
          <MessageSquare className="w-4 h-4 mr-3" />
          Conversaciones
        </Button>
      </div>

      {/* Chatbot toggle + Logout */}
      <div className="p-2 border-t border-gray-200 space-y-3">
        <div className="flex items-center justify-between px-2">
          <div className="flex items-center gap-2 text-gray-700">
            <Zap className="w-4 h-4 text-purple-600" />
            <span className="text-sm font-medium">Activar Chatbot</span>
          </div>
          <Switch checked={botEnabled} onCheckedChange={toggleBot} />
        </div>
        <Button variant="ghost" className="w-full justify-start text-gray-600 hover:text-gray-900">
          <LogOut className="w-4 h-4 mr-3" />
          Cerrar Sesión
        </Button>
      </div>
    </div>
  )
}
