import { supabase } from './supabase';

/**
 * Skills are the join between the catalogue and the roster: a service names the
 * skills it needs, and dispatch only offers people who hold them
 * (`eligible_technicians`). This module reads the skill list and saves a
 * technician's set through the owner RPC.
 */

export type SkillOption = {
  id: string;
  name: string;
};

export type TechnicianSkills = {
  technicianId: string;
  skillIds: string[];
};

export type SkillCatalogue = {
  skills: SkillOption[];
  technicians: TechnicianSkills[];
};

const fail = (message: string): never => {
  throw new Error(message);
};

export async function loadSkillCatalogue(): Promise<SkillCatalogue> {
  const [skillsRes, linksRes] = await Promise.all([
    supabase.from('skills').select('id, name').order('name'),
    supabase.from('technician_skills').select('technician_id, skill_id'),
  ]);

  const failure = skillsRes.error ?? linksRes.error;
  if (failure) fail(failure.message);

  const byTechnician = new Map<string, string[]>();
  for (const link of linksRes.data ?? []) {
    const list = byTechnician.get(link.technician_id) ?? [];
    list.push(link.skill_id);
    byTechnician.set(link.technician_id, list);
  }

  return {
    skills: (skillsRes.data ?? []).map((row) => ({ id: row.id, name: row.name })),
    technicians: [...byTechnician].map(([technicianId, skillIds]) => ({ technicianId, skillIds })),
  };
}

/** Owner: replace a technician's skills. The RPC validates ids and audits the change. */
export async function setTechnicianSkills(technicianId: string, skillIds: string[]): Promise<void> {
  const { error } = await supabase.rpc('set_technician_skills', {
    p_technician: technicianId,
    p_skill_ids: skillIds,
  });
  if (error) fail(error.message);
}
