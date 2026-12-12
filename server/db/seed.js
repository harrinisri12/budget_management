import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server environment variables
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseSecretKey = process.env.SUPABASE_SECRET_KEY;

if (!supabaseUrl || !supabaseSecretKey || supabaseUrl.includes('your-project')) {
  console.log('⚠️ Note: Valid SUPABASE_URL and SUPABASE_SECRET_KEY in server/.env are required to run database seeding.');
}

const supabaseAdmin = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseSecretKey || 'placeholder',
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  }
);

const ACADEMIC_YEAR_CONFIG = {
  academic_year: '2026-2027',
  financial_year: '2026-27',
  status: 'ACTIVE',
  is_active: true
};

const CATEGORY_SEEDS = [
  {
    name: 'CSEA Association',
    description: 'Departmental student association activities, workshops, and guest lectures.',
    subcategories: [
      'Renaissance',
      'Workshop',
      'Guest Lecture',
      'Validation',
      'Inaugural',
      'Partial Guest Lecture',
      'Orientation',
      'Crescita',
      'Senior-Junior Interaction'
    ]
  },
  {
    name: 'CCC Coding Club',
    description: 'Coding club training sessions, programming contests, and hackathons.',
    subcategories: ['Coding Contest', 'Training', 'Hackathon']
  },
  {
    name: 'Lab & Equipment',
    description: 'Laboratory hardware, software licenses, and networking infrastructure.',
    subcategories: ['Hardware Upgrade', 'Software Licenses', 'Networking Infrastructure']
  },
  {
    name: 'Technical Workshop',
    description: 'Technical and skill-development workshops.',
    subcategories: ['Technical Workshop', 'Non-Technical Workshop']
  },
  {
    name: 'Department Maintenance',
    description: 'Routine laboratory maintenance and departmental consumables.',
    subcategories: ['Lab Maintenance', 'Office Consumables']
  },
  {
    name: 'Academic Research',
    description: 'Research publications, patent filings, and academic initiatives.',
    subcategories: ['Paper Publications', 'Patent Filings']
  }
];

/**
 * Reads and validates explicitly configured approved budget values from environment variables:
 * - APPROVED_ANNUAL_BUDGET: positive number
 * - APPROVED_CATEGORY_BUDGETS: JSON object mapping category names to non-negative numbers
 */
function loadApprovedBudgetConfig(categories) {
  const rawAnnual = process.env.APPROVED_ANNUAL_BUDGET;
  const rawCategoryMap = process.env.APPROVED_CATEGORY_BUDGETS;

  if (!rawAnnual || !rawCategoryMap) {
    console.warn(
      '⚠️ Approved budget configuration (APPROVED_ANNUAL_BUDGET and APPROVED_CATEGORY_BUDGETS) is not set. Skipping budget creation.'
    );
    return null;
  }

  const annualBudget = Number(rawAnnual);
  if (!Number.isFinite(annualBudget) || annualBudget <= 0) {
    console.warn(
      '⚠️ Invalid APPROVED_ANNUAL_BUDGET value in environment configuration. Skipping budget creation.'
    );
    return null;
  }

  let parsedCategories;
  try {
    parsedCategories = JSON.parse(rawCategoryMap);
  } catch {
    console.warn(
      '⚠️ APPROVED_CATEGORY_BUDGETS is not valid JSON. Skipping budget creation.'
    );
    return null;
  }

  if (!parsedCategories || typeof parsedCategories !== 'object' || Array.isArray(parsedCategories)) {
    console.warn(
      '⚠️ APPROVED_CATEGORY_BUDGETS must be a JSON object mapping category names to numbers. Skipping budget creation.'
    );
    return null;
  }

  const allocations = {};
  let totalAllocated = 0;

  for (const cat of categories) {
    if (!(cat.name in parsedCategories)) {
      console.warn(
        `⚠️ Missing approved allocation for category "${cat.name}" in APPROVED_CATEGORY_BUDGETS. Skipping budget creation.`
      );
      return null;
    }

    const amount = Number(parsedCategories[cat.name]);
    if (!Number.isFinite(amount) || amount < 0) {
      console.warn(
        `⚠️ Invalid approved allocation for category "${cat.name}". Skipping budget creation.`
      );
      return null;
    }

    allocations[cat.name] = amount;
    totalAllocated += amount;
  }

  if (totalAllocated !== annualBudget) {
    console.warn(
      `⚠️ Sum of approved category allocations (${totalAllocated}) does not match APPROVED_ANNUAL_BUDGET (${annualBudget}). Skipping budget creation.`
    );
    return null;
  }

  return {
    annualBudget,
    allocations
  };
}

async function ensureAdminUser({ email, password, name }) {
  const { data: usersPage, error: listError } = await supabaseAdmin.auth.admin.listUsers({
    page: 1,
    perPage: 1000
  });
  if (listError) throw listError;

  const existingUser = usersPage?.users?.find(
    (u) => (u.email || '').toLowerCase() === email.toLowerCase()
  );

  if (existingUser) {
    return { user: existingUser, created: false };
  }

  if (!password) {
    console.warn(
      '⚠️ SEED_DEFAULT_PASSWORD is not configured in server/.env. Skipping creation of new admin auth user.'
    );
    return { user: null, created: false };
  }

  const { data: createdData, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name, role: 'admin' }
  });
  if (createError) throw createError;

  return { user: createdData.user, created: true };
}

async function ensureAdminProfile({ id, name, email, departmentId }) {
  const { data: existingProfile, error: selectError } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('id', id)
    .maybeSingle();
  if (selectError) throw selectError;

  if (existingProfile) {
    return { created: false };
  }

  const { error: insertError } = await supabaseAdmin.from('profiles').insert({
    id,
    name,
    email,
    role: 'admin',
    department_id: departmentId,
    designation: 'Department Budget Administrator',
    status: 'Active'
  });
  if (insertError) throw insertError;

  return { created: true };
}

export async function seedDatabase() {
  console.log('🚀 Starting Kongu CSE Budget Management Database Seed...');

  if (!supabaseUrl || !supabaseSecretKey || supabaseUrl.includes('your-project')) {
    console.warn('⚠️ Skipping database seed: missing valid SUPABASE_URL or SUPABASE_SECRET_KEY.');
    return;
  }

  try {
    // 1. Seed Department (CSE)
    console.log('🏢 Verifying Department (CSE)...');
    const { data: existingDept, error: deptSelectError } = await supabaseAdmin
      .from('departments')
      .select('id, code, name')
      .eq('code', 'CSE')
      .maybeSingle();
    if (deptSelectError) throw deptSelectError;

    let deptId = existingDept?.id;
    if (!existingDept) {
      const { data: newDept, error: deptInsertError } = await supabaseAdmin
        .from('departments')
        .insert({
          name: 'Computer Science and Engineering (CSE)',
          code: 'CSE'
        })
        .select('id')
        .single();
      if (deptInsertError) throw deptInsertError;

      deptId = newDept.id;
      console.log('✅ Department CSE created.');
    } else {
      console.log('ℹ️ Department CSE already exists (untouched).');
    }

    // 2. Seed Default System Administrator Only (never overwrite existing credentials or profile)
    console.log('👤 Verifying System Administrator...');
    const adminEmail = 'admin@kongu.edu';
    const { user: adminAuthUser, created: adminAuthCreated } = await ensureAdminUser({
      email: adminEmail,
      password: process.env.SEED_DEFAULT_PASSWORD,
      name: 'System Administrator'
    });

    if (adminAuthUser) {
      const { created: adminProfileCreated } = await ensureAdminProfile({
        id: adminAuthUser.id,
        name: 'System Administrator',
        email: adminEmail,
        departmentId: deptId
      });

      console.log(
        adminAuthCreated || adminProfileCreated
          ? '✅ Default administrator account initialized.'
          : 'ℹ️ Administrator account already exists (credentials and profile untouched).'
      );
    }

    // 3. Load and Validate Approved Budget Configuration (no hardcoded budget amounts)
    const approvedBudget = loadApprovedBudgetConfig(CATEGORY_SEEDS);

    // 4. Seed Academic Year (2026-2027)
    console.log('📅 Verifying Academic Year...');
    const { data: existingAy, error: aySelectError } = await supabaseAdmin
      .from('academic_years')
      .select('id')
      .eq('academic_year', ACADEMIC_YEAR_CONFIG.academic_year)
      .maybeSingle();
    if (aySelectError) throw aySelectError;

    let ayId = existingAy?.id;
    if (!existingAy) {
      const ayPayload = {
        academic_year: ACADEMIC_YEAR_CONFIG.academic_year,
        status: ACADEMIC_YEAR_CONFIG.status,
        is_active: ACADEMIC_YEAR_CONFIG.is_active
      };
      if (approvedBudget) {
        ayPayload.budget = approvedBudget.annualBudget;
      }

      const { data: newAy, error: ayInsertError } = await supabaseAdmin
        .from('academic_years')
        .insert(ayPayload)
        .select('id')
        .single();
      if (ayInsertError) throw ayInsertError;

      ayId = newAy.id;
      console.log(`✅ Academic year ${ACADEMIC_YEAR_CONFIG.academic_year} created.`);
    } else {
      console.log(`ℹ️ Academic year ${ACADEMIC_YEAR_CONFIG.academic_year} already exists (untouched).`);
    }

    // 5. Seed General Categories and Subcategories (never overwrite existing records)
    console.log('📂 Verifying Categories & Subcategories...');
    for (const catSeed of CATEGORY_SEEDS) {
      const { data: existingCat, error: catSelectError } = await supabaseAdmin
        .from('categories')
        .select('id')
        .eq('academic_year_id', ayId)
        .eq('name', catSeed.name)
        .maybeSingle();
      if (catSelectError) throw catSelectError;

      let catId = existingCat?.id;
      if (!existingCat) {
        const { data: newCat, error: catInsertError } = await supabaseAdmin
          .from('categories')
          .insert({
            academic_year_id: ayId,
            name: catSeed.name,
            description: catSeed.description
          })
          .select('id')
          .single();
        if (catInsertError) throw catInsertError;
        catId = newCat.id;
      }

      if (approvedBudget) {
        const { data: existingCatBudget, error: cbSelectError } = await supabaseAdmin
          .from('category_budgets')
          .select('id')
          .eq('category_id', catId)
          .maybeSingle();
        if (cbSelectError) throw cbSelectError;

        if (!existingCatBudget) {
          const { error: cbInsertError } = await supabaseAdmin
            .from('category_budgets')
            .insert({
              category_id: catId,
              amount: approvedBudget.allocations[catSeed.name]
            });
          if (cbInsertError) throw cbInsertError;
        }
      }

      for (const subName of catSeed.subcategories) {
        const { data: existingSub, error: subSelectError } = await supabaseAdmin
          .from('subcategories')
          .select('id')
          .eq('category_id', catId)
          .eq('name', subName)
          .maybeSingle();
        if (subSelectError) throw subSelectError;

        if (!existingSub) {
          const { error: subInsertError } = await supabaseAdmin
            .from('subcategories')
            .insert({
              category_id: catId,
              name: subName
            });
          if (subInsertError) throw subInsertError;
        }
      }
    }
    console.log('✅ Categories and subcategories verified.');

    // 6. Seed Approved Department Budget & Categories (FY 2026-27) Only If Approved Config Exists
    if (approvedBudget) {
      console.log('💰 Verifying Approved Department Budget...');
      const { data: existingBudget, error: budgetSelectError } = await supabaseAdmin
        .from('budgets')
        .select('id')
        .eq('department_id', deptId)
        .eq('financial_year', ACADEMIC_YEAR_CONFIG.financial_year)
        .maybeSingle();
      if (budgetSelectError) throw budgetSelectError;

      let budgetId = existingBudget?.id;
      if (!existingBudget) {
        const { data: newBudget, error: budgetInsertError } = await supabaseAdmin
          .from('budgets')
          .insert({
            department_id: deptId,
            financial_year: ACADEMIC_YEAR_CONFIG.financial_year,
            total_budget: approvedBudget.annualBudget
          })
          .select('id')
          .single();
        if (budgetInsertError) throw budgetInsertError;

        budgetId = newBudget.id;
        console.log(`✅ Approved budget for FY ${ACADEMIC_YEAR_CONFIG.financial_year} created.`);
      } else {
        console.log(`ℹ️ Budget for FY ${ACADEMIC_YEAR_CONFIG.financial_year} already exists (untouched).`);
      }

      for (const cat of CATEGORY_SEEDS) {
        const { data: existingLegacyCat, error: legacyCatSelectError } = await supabaseAdmin
          .from('budget_categories')
          .select('id')
          .eq('budget_id', budgetId)
          .eq('name', cat.name)
          .maybeSingle();
        if (legacyCatSelectError) throw legacyCatSelectError;

        if (!existingLegacyCat) {
          const { error: legacyCatInsertError } = await supabaseAdmin
            .from('budget_categories')
            .insert({
              budget_id: budgetId,
              name: cat.name,
              allocated_amount: approvedBudget.allocations[cat.name],
              spent_amount: 0
            });
          if (legacyCatInsertError) throw legacyCatInsertError;
        }
      }
      console.log('✅ Approved department budget categories verified (initial spent_amount: 0).');
    }

    console.log('🎉 Database Seeding Completed Successfully!');
  } catch (err) {
    console.error('❌ Seeding failed:', err);
    process.exitCode = 1;
  }
}

// If run directly via node server/db/seed.js
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedDatabase();
}
