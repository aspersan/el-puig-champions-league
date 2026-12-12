<script setup lang="ts">
import AdminDialog from '../../../../components/admin/AdminDialog.vue'
import AppButton from '../../../../components/ui/AppButton.vue'
import EmptyState from '../../../../components/ui/EmptyState.vue'
import ErrorState from '../../../../components/ui/ErrorState.vue'
import LoadingState from '../../../../components/ui/LoadingState.vue'
import MatchCard from '../../../../components/ui/MatchCard.vue'
import SectionHeader from '../../../../components/ui/SectionHeader.vue'
import { useAdminKnockout } from '../../../../composables/useAdminKnockout'
import {
  describeKnockoutError, knockoutMatchTitle, knockoutRoundLabels, knockoutRounds,
} from '../../../../utils/admin-knockout'
import { tournamentResult } from '../../../../utils/admin-tournaments'
import { tournamentDate } from '../../../../utils/public-tournament'

definePageMeta({ layout: false, key: route => route.path })
useHead({ title: 'Eliminatorias · El Puig Champions League', meta: [{ name: 'robots', content: 'noindex' }] })

const tournamentId = String(useRoute().params.tournamentId)
const {
  tournament, matches, standings, readiness, loading, missing, loadError,
  saveState, saving, saveError, savingAction, load, save, clearSaveFeedback,
} = useAdminKnockout(tournamentId)
const confirmations = {
  generate: {
    title: 'Regenerar cuadro',
    description: 'Se sustituirán todos los partidos de eliminatoria. Se perderán los cruces asignados y los horarios editados.',
    variant: 'danger',
  },
  delete: {
    title: 'Eliminar cuadro',
    description: 'Se eliminarán todos los partidos de eliminatoria. Se conservarán los partidos de grupo.',
    variant: 'danger',
  },
} as const
const dialog = ref<keyof typeof confirmations>()
const rounds = computed(() => knockoutRounds(matches.value ?? []))
const disabled = computed(() => loading.value || saving.value || !!loadError.value || !readiness.value)
const canGenerate = computed(() => !disabled.value && !readiness.value?.generationBlocks.length)
const result = computed(() => tournament.value && matches.value && tournamentResult(tournament.value, matches.value))
const tournamentSummary = computed(() => tournament.value
  ? [tournament.value.name, tournamentDate(tournament.value.date)].filter(Boolean).join(' · ')
  : undefined,
)

function openDialog(kind: NonNullable<typeof dialog.value>) {
  clearSaveFeedback()
  dialog.value = kind
}

function cancelDialog() {
  if (saving.value) return
  dialog.value = undefined
  clearSaveFeedback()
}

async function afterSave(saved: boolean) {
  if (!saved) return
  dialog.value = undefined
  await load()
}

async function generate() {
  if (!canGenerate.value) return
  if (rounds.value.length && dialog.value !== 'generate') {
    openDialog('generate')
    return
  }
  await afterSave(await save({ action: 'generate' }))
}

async function confirmAction() {
  if (disabled.value) return
  switch (dialog.value) {
    case 'generate': return generate()
    case 'delete':
      if (rounds.value.length && !readiness.value?.started) await afterSave(await save({ action: 'delete' }))
      break
  }
}

</script>

<template>
  <NuxtLayout name="admin" :save-state="saveState" :tournament-summary="tournamentSummary">
    <div class="space-y-5">
      <NuxtLink to="/admin/eliminatorias" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">← Cambiar torneo</NuxtLink>
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div class="min-w-0 wrap-anywhere"><SectionHeader title="Eliminatorias" :subtitle="tournament?.name" /></div>
        <AppButton v-if="tournament" variant="secondary" :disabled="loading || saving" @click="load">
          {{ loading ? 'Actualizando…' : 'Actualizar' }}
        </AppButton>
      </div>
      <ErrorState v-if="loadError" :message="loadError" :retryable="!tournament && !missing" @retry="load" />
      <LoadingState v-else-if="!tournament" message="Cargando el cuadro…" />

      <template v-if="tournament && standings && readiness">
        <nav class="flex flex-wrap gap-x-4" aria-label="Gestionar esta edición">
          <NuxtLink :to="`/admin/torneos/${tournamentId}`" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">Configuración del torneo →</NuxtLink>
          <NuxtLink :to="`/admin/calendario/${tournamentId}`" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">Calendario →</NuxtLink>
          <NuxtLink to="/admin/directo" class="inline-flex min-h-11 items-center text-sm font-semibold text-accent">Control en directo →</NuxtLink>
        </nav>

        <section class="space-y-3 rounded-panel border border-border bg-surface p-4 sm:p-5" aria-labelledby="knockout-readiness">
          <h2 id="knockout-readiness" class="font-display text-2xl font-bold">Preparación del cuadro</h2>
          <p class="text-sm text-muted">
            {{ readiness.completeGroups }} de {{ standings.groups.length }} grupos finalizados ·
            {{ readiness.qualifiers.length }} de {{ readiness.expected }} equipos necesarios para {{ knockoutRoundLabels[tournament.knockoutStart].toLowerCase() }}.
          </p>
          <ul v-if="readiness.generationBlocks.length" class="list-disc space-y-1 pl-5 text-sm text-muted">
            <li v-for="error in readiness.generationBlocks" :key="error">
              {{ describeKnockoutError({ error }, 'generate', { expected: readiness.expected, actual: readiness.qualifiers.length }) }}
              <span v-if="error === 'unresolved_tie'"> El desempate manual se añadirá en el próximo paso.</span>
            </li>
          </ul>
          <p v-else class="text-sm text-muted">La clasificación definitiva está lista para generar el cuadro.</p>
          <div class="flex flex-wrap gap-2">
            <AppButton :variant="rounds.length ? 'secondary' : 'primary'" :disabled="!canGenerate" @click="generate">
              {{ saving && savingAction === 'generate' ? 'Generando…' : rounds.length ? 'Regenerar cuadro' : 'Generar cuadro' }}
            </AppButton>
            <template v-if="rounds.length">
              <AppButton variant="danger" :disabled="disabled || readiness.started" aria-haspopup="dialog" @click="openDialog('delete')">
                Eliminar cuadro
              </AppButton>
            </template>
          </div>
          <p v-if="!dialog && saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        </section>

        <EmptyState v-if="!rounds.length" message="Todavía no se ha generado el cuadro." />
        <template v-else>
          <section v-for="round in rounds" :key="round.stage" class="space-y-3" :aria-labelledby="`round-${round.stage}`">
            <h2 :id="`round-${round.stage}`" class="font-display text-2xl font-bold">{{ knockoutRoundLabels[round.stage] }}</h2>
            <div class="grid min-w-0 gap-3 xl:grid-cols-2">
              <div v-for="(match, index) in round.matches" :key="match.id" class="min-w-0 space-y-1">
                <h3 v-if="round.matches.length > 1" class="text-sm font-semibold text-muted">{{ knockoutMatchTitle(round.stage, index + 1) }}</h3>
                <MatchCard :match="match" />
              </div>
            </div>
            <dl
              v-if="round.stage === 'final' && (result?.champion || result?.runnerUp)"
              class="flex flex-wrap gap-x-6 gap-y-2 rounded-panel border border-border bg-surface p-4"
            >
              <div v-if="result.champion" class="min-w-0">
                <dt class="text-sm text-success">Campeón</dt><dd class="font-semibold wrap-anywhere">{{ result.champion }}</dd>
              </div>
              <div v-if="result.runnerUp" class="min-w-0">
                <dt class="text-sm text-muted">Subcampeón</dt><dd class="font-semibold wrap-anywhere">{{ result.runnerUp }}</dd>
              </div>
            </dl>
          </section>
        </template>
      </template>
    </div>
    <AdminDialog v-if="dialog" :title="confirmations[dialog].title" :busy="saving" @cancel="cancelDialog">
      <div class="space-y-4">
        <p>{{ confirmations[dialog].description }}</p>
        <p v-if="saveError" role="alert" class="text-sm text-danger">{{ saveError }}</p>
        <div class="flex flex-wrap justify-end gap-2">
          <AppButton variant="secondary" :disabled="saving" @click="cancelDialog">Cancelar</AppButton>
          <AppButton :variant="confirmations[dialog].variant" :disabled="disabled" @click="confirmAction">
            {{ saving ? 'Guardando…' : confirmations[dialog].title }}
          </AppButton>
        </div>
      </div>
    </AdminDialog>
  </NuxtLayout>
</template>
