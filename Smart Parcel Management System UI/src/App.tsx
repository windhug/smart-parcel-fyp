import ResidentApp from "./phase2/ResidentApp"
import CourierDeliveryApp from "./phase3/CourierDeliveryApp"

export default function App() {
  return window.location.pathname === "/courier" ? (
    <CourierDeliveryApp />
  ) : (
    <ResidentApp />
  )
}
