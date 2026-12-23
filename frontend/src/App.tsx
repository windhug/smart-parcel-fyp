import ResidentApp from "./phase2/ResidentApp"
import CourierDeliveryApp from "./phase3/CourierDeliveryApp"
import PasswordResetScreen from "./ui/PasswordResetScreen"

export default function App() {
  if (window.location.pathname === "/") {
    const auth = new URLSearchParams(window.location.search).get("auth")
    if (auth === "forgot" || auth === "reset") return <PasswordResetScreen mode={auth} />
  }
  return window.location.pathname === "/courier" ? (
    <CourierDeliveryApp />
  ) : (
    <ResidentApp />
  )
}
