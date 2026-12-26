import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The CSP forbids data: URIs, so assets are never inlined.
export default defineConfig({ plugins: [react()], build: { assetsInlineLimit: 0 } });
