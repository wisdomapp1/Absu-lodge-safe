import type { UserProfile } from '../domain/types.ts';

export interface SugAdminAccount {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  officeTitle: string;
  active: boolean;
  createdAt: string;
}

export const DEMO_USERS: Record<string, UserProfile> = {
  student: {
    uid: 'demo_stu_absu',
    fullName: 'ABSU Student (Demo)',
    email: 'student.demo@absulodgesafe.ng',
    phone: '+2348030000001',
    whatsappNumber: '+2348030000001',
    role: 'student',
    matricNumber: 'DEMO/STUDENT',
    department: 'General Studies',
    faculty: 'Abia State University',
    isDemo: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  agent: {
    uid: 'demo_agt_absu',
    fullName: 'Verified Agent (Demo)',
    email: 'agent.demo@absulodgesafe.ng',
    phone: '+2348030000002',
    whatsappNumber: '+2348030000002',
    role: 'agent',
    isDemo: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  sug_admin: {
    uid: 'demo_sug_president',
    fullName: 'SUG Admin (Demo)',
    email: 'sug.demo@absulodgesafe.ng',
    phone: '+2348030000003',
    whatsappNumber: '+2348030000003',
    role: 'sug_admin',
    department: 'SUG Secretariat',
    faculty: 'Students Union Government',
    isDemo: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  sug_president: {
    uid: 'demo_sug_president',
    fullName: 'SUG Admin (Demo)',
    email: 'sug.demo@absulodgesafe.ng',
    phone: '+2348030000003',
    whatsappNumber: '+2348030000003',
    role: 'sug_admin',
    department: 'SUG Secretariat',
    faculty: 'Students Union Government',
    isDemo: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  super_admin: {
    uid: 'demo_tech_manager',
    fullName: 'Super Admin (Demo)',
    email: 'superadmin.demo@absulodgesafe.ng',
    phone: '+2348030000004',
    whatsappNumber: '+2348030000004',
    role: 'super_admin',
    isDemo: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  tech_manager: {
    uid: 'demo_tech_manager',
    fullName: 'Super Admin (Demo)',
    email: 'superadmin.demo@absulodgesafe.ng',
    phone: '+2348030000004',
    whatsappNumber: '+2348030000004',
    role: 'super_admin',
    isDemo: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
};
