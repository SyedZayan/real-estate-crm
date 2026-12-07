export const leadStages = ['New', 'Contacted', 'Site Visit', 'Interested', 'Negotiation', 'Lost'] as const;
export const pipelineStages = [...leadStages, 'Booked'] as const;

export interface AgencyLead {
  id: string;
  name: string;
  phone: string;
  assigned_to: string;
  saved_stage: (typeof leadStages)[number];
  stage: (typeof pipelineStages)[number];
}
