import {
  Cpu, Headphones, Keyboard, Laptop, Monitor, Mouse, Network, Package, Plug, Printer, Smartphone, Tablet, Video,
} from 'lucide-react'

const ICONS = {
  laptop: Laptop, cpu: Cpu, monitor: Monitor, keyboard: Keyboard, mouse: Mouse, plug: Plug, tablet: Tablet,
  smartphone: Smartphone, headphones: Headphones, video: Video, network: Network, printer: Printer,
}
export const categoryIcon = (name) => ICONS[name] ?? Package
