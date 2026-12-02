#include "bms_state.h"
#include "bms_config.h"

#include "stm32g4xx_hal.h"

#include <array>
#include <cstdint>

namespace {

I2C_HandleTypeDef hi2c3;
SPI_HandleTypeDef hspi1;
TIM_HandleTypeDef htim_watchdog;

void systemClockConfig();
void gpioInit();
void i2cInit();
void spiInit();
void watchdogInit();

extern "C" void SysTick_Handler(void) {
    HAL_IncTick();
}

void systemClockConfig() {
    RCC_OscInitTypeDef osc{};
    osc.OscillatorType = RCC_OSCILLATORTYPE_HSE;
    osc.HSEState = RCC_HSE_ON;
    osc.PLL.PLLState = RCC_PLL_ON;
    osc.PLL.PLLSource = RCC_PLLSOURCE_HSE;
    osc.PLL.PLLM = RCC_PLLM_DIV2;
    osc.PLL.PLLN = 85;
    osc.PLL.PLLP = RCC_PLLP_DIV2;
    osc.PLL.PLLQ = RCC_PLLQ_DIV2;
    osc.PLL.PLLR = RCC_PLLR_DIV2;
    HAL_RCC_OscConfig(&osc);

    RCC_ClkInitTypeDef clk{};
    clk.ClockType = RCC_CLOCKTYPE_SYSCLK | RCC_CLOCKTYPE_HCLK |
                    RCC_CLOCKTYPE_PCLK1 | RCC_CLOCKTYPE_PCLK2;
    clk.SYSCLKSource = RCC_SYSCLKSOURCE_PLLCLK;
    clk.AHBCLKDivider = RCC_SYSCLK_DIV1;
    clk.APB1CLKDivider = RCC_HCLK_DIV1;
    clk.APB2CLKDivider = RCC_HCLK_DIV1;
    HAL_RCC_ClockConfig(&clk, FLASH_LATENCY_4);
}

void gpioInit() {
    __HAL_RCC_GPIOA_CLK_ENABLE();
    __HAL_RCC_GPIOB_CLK_ENABLE();
    __HAL_RCC_GPIOC_CLK_ENABLE();
    __HAL_RCC_GPIOD_CLK_ENABLE();
    __HAL_RCC_GPIOE_CLK_ENABLE();

    GPIO_InitTypeDef gpio{};
    gpio.Pin = GPIO_PIN_4;
    gpio.Mode = GPIO_MODE_OUTPUT_PP;
    gpio.Pull = GPIO_NOPULL;
    gpio.Speed = GPIO_SPEED_FREQ_LOW;
    HAL_GPIO_Init(GPIOA, &gpio);
    HAL_GPIO_WritePin(GPIOA, GPIO_PIN_4, GPIO_PIN_SET);

    gpio.Pin = GPIO_PIN_2 | GPIO_PIN_3 | GPIO_PIN_4 | GPIO_PIN_5;
    gpio.Mode = GPIO_MODE_OUTPUT_PP;
    gpio.Pull = GPIO_NOPULL;
    HAL_GPIO_Init(GPIOE, &gpio);
    HAL_GPIO_WritePin(GPIOE, gpio.Pin, GPIO_PIN_RESET);

    gpio.Pin = GPIO_PIN_8;
    gpio.Mode = GPIO_MODE_OUTPUT_OD;
    gpio.Pull = GPIO_PULLUP;
    HAL_GPIO_Init(GPIOC, &gpio);
}

void i2cInit() {
    __HAL_RCC_I2C3_CLK_ENABLE();
    hi2c3.Instance = I2C3;
    hi2c3.Init.Timing = 0x30A0A7FBU;
    hi2c3.Init.OwnAddress1 = 0U;
    hi2c3.Init.AddressingMode = I2C_ADDRESSINGMODE_7BIT;
    hi2c3.Init.DualAddressMode = I2C_DUALADDRESS_DISABLE;
    hi2c3.Init.GeneralCallMode = I2C_GENERALCALL_DISABLE;
    hi2c3.Init.NoStretchMode = I2C_NOSTRETCH_DISABLE;
    HAL_I2C_Init(&hi2c3);
}

void spiInit() {
    __HAL_RCC_SPI1_CLK_ENABLE();
    hspi1.Instance = SPI1;
    hspi1.Init.Mode = SPI_MODE_MASTER;
    hspi1.Init.Direction = SPI_DIRECTION_2LINES;
    hspi1.Init.DataSize = SPI_DATASIZE_8BIT;
    hspi1.Init.CLKPolarity = SPI_POLARITY_LOW;
    hspi1.Init.CLKPhase = SPI_PHASE_1EDGE;
    hspi1.Init.NSS = SPI_NSS_SOFT;
    hspi1.Init.BaudRatePrescaler = SPI_BAUDRATEPRESCALER_64;
    hspi1.Init.FirstBit = SPI_FIRSTBIT_MSB;
    hspi1.Init.TIMode = SPI_TIMODE_DISABLE;
    hspi1.Init.CRCCalculation = SPI_CRCCALCULATION_DISABLE;
    HAL_SPI_Init(&hspi1);
}

void watchdogInit() {
    __HAL_RCC_TIM3_CLK_ENABLE();
    htim_watchdog.Instance = TIM3;
    htim_watchdog.Init.Prescaler = 17000U - 1U;
    htim_watchdog.Init.CounterMode = TIM_COUNTERMODE_UP;
    htim_watchdog.Init.Period = 100U;
    htim_watchdog.Init.ClockDivision = TIM_CLOCKDIVISION_DIV1;
    HAL_TIM_Base_Init(&htim_watchdog);
}

void failSafe(const char* reason) {
    (void)reason;
    HAL_GPIO_WritePin(GPIOE,
                      GPIO_PIN_2 | GPIO_PIN_3 | GPIO_PIN_4 | GPIO_PIN_5,
                      GPIO_PIN_RESET);
}

} // namespace

int main() {
    HAL_Init();
    systemClockConfig();
    gpioInit();
    i2cInit();
    spiInit();
    watchdogInit();

    bms::StateMachine stateMachine;
    bms::Measurements measurements;
    bms::Inputs inputs;
    std::uint32_t lastMeasurementMs = HAL_GetTick();

    measurements.measurementValid = false;
    stateMachine.update(measurements, inputs, bms::kLoopPeriodMs);

    for (;;) {
        const std::uint32_t now = HAL_GetTick();
        if (now - lastMeasurementMs >= bms::kMeasurementPeriodMs) {
            lastMeasurementMs = now;

            // Hardware integration point: replace these with BQ76952 direct
            // subcommand reads and MCU ADC/NTC conversions.
            measurements.measurementValid = false;
        }

        stateMachine.update(measurements, inputs, bms::kLoopPeriodMs);

        const bms::Outputs outputs = stateMachine.outputs();
        HAL_GPIO_WritePin(GPIOE, GPIO_PIN_2,
                          outputs.mainContactor ? GPIO_PIN_SET : GPIO_PIN_RESET);
        HAL_GPIO_WritePin(GPIOE, GPIO_PIN_3,
                          outputs.dischargeEnable ? GPIO_PIN_SET : GPIO_PIN_RESET);
        HAL_GPIO_WritePin(GPIOE, GPIO_PIN_4,
                          outputs.prechargeContactor ? GPIO_PIN_SET : GPIO_PIN_RESET);
        HAL_GPIO_WritePin(GPIOE, GPIO_PIN_5,
                          outputs.chargeEnable ? GPIO_PIN_SET : GPIO_PIN_RESET);

        if (stateMachine.state() == bms::State::Fault) {
            failSafe("BMS protection fault");
        }

        HAL_Delay(bms::kLoopPeriodMs);
    }
}
