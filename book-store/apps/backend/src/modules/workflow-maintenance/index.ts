import { Module } from "@medusajs/framework/utils"
import WorkflowMaintenance from "./service"

export default Module("workflowMaintenance", { service: WorkflowMaintenance })
